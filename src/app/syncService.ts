/**
 * The exported D-Bus object. Methods start an operation and return at once;
 * completion is reported with the enumerated `OperationFinished` signal.
 */
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { BUSY_ERROR, INTERFACE_XML, Operation, OperationResult } from '../shared/dbus.js';
import { logger } from '../shared/utils.js';

const log = logger('service');

export interface SyncOperations {
  save(): Promise<void>;
  read(): Promise<void>;
}

export interface ApplicationHold {
  hold(): void;
  release(): void;
  quit(): void;
}

export class SyncService {
  private busy = false;
  private quitRequested = false;
  private exported?: Gio.DBusExportedObject;

  constructor(
    private readonly engine: SyncOperations,
    private readonly app: ApplicationHold,
  ) {}

  export(connection: Gio.DBusConnection, objectPath: string): void {
    this.exported = Gio.DBusExportedObject.wrapJSObject(INTERFACE_XML, this);
    this.exported.export(connection, objectPath);
  }

  unexport(): void {
    this.exported?.unexport();
    this.exported = undefined;
  }

  get Busy(): boolean {
    return this.busy;
  }

  SaveAsync(_parameters: unknown[], invocation: Gio.DBusMethodInvocation): void {
    this.start(Operation.SAVE, invocation);
  }

  ReadAsync(_parameters: unknown[], invocation: Gio.DBusMethodInvocation): void {
    this.start(Operation.READ, invocation);
  }

  QuitAsync(_parameters: unknown[], invocation: Gio.DBusMethodInvocation): void {
    invocation.return_value(null);
    this.requestQuit();
  }

  /** Quits the app now, or as soon as the running operation finishes. */
  requestQuit(): void {
    this.quitRequested = true;
    if (!this.busy) this.app.quit();
  }

  private start(operation: Operation, invocation: Gio.DBusMethodInvocation): void {
    if (this.quitRequested) {
      invocation.return_dbus_error(BUSY_ERROR, 'The sync app is shutting down');
      return;
    }
    if (this.busy) {
      invocation.return_dbus_error(BUSY_ERROR, 'Another sync operation is in progress');
      return;
    }
    this.setBusy(true);
    this.app.hold();
    invocation.return_value(null);

    const task = operation === Operation.SAVE ? this.engine.save() : this.engine.read();
    task
      .then(
        () => OperationResult.SUCCESS,
        (error) => {
          log.warn(`${operation} failed: ${error}`);
          return OperationResult.FAILURE;
        },
      )
      .then((result) => {
        this.exported?.emit_signal('OperationFinished', new GLib.Variant('(ss)', [operation, result]));
        this.setBusy(false);
        this.app.release();
        if (this.quitRequested) this.app.quit();
      });
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.exported?.emit_property_changed('Busy', GLib.Variant.new_boolean(busy));
  }
}
