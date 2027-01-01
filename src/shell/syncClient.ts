/**
 * Shell-side D-Bus client for the app. It only forwards the enumerated status
 * values from the contract; anything else is ignored.
 */
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {
  APP_ID,
  INTERFACE_NAME,
  INTERFACE_XML,
  OBJECT_PATH,
  Operation,
  OperationResult,
  isOperation,
  isOperationResult,
} from '../shared/dbus.js';

export interface SyncClientListener {
  onBusyChanged(busy: boolean): void;
  onFinished(operation: Operation, result: OperationResult): void;
}

const isBoolean = (value: GLib.Variant | null): value is GLib.Variant =>
  value !== null && value.get_type_string() === 'b';

export class SyncClient {
  private connection?: { proxy: Gio.DBusProxy; signalIds: number[] };
  private readonly cancellable = new Gio.Cancellable();
  private destroyed = false;

  constructor(private readonly listener: SyncClientListener) {}

  async connect(): Promise<void> {
    let proxy: Gio.DBusProxy;
    try {
      proxy = await this.createProxy();
    } catch (error) {
      if (this.destroyed) return;
      throw error;
    }
    if (this.destroyed) return;

    const signalIds = [
      proxy.connect('g-signal', (_proxy, _sender: string, name: string, parameters: GLib.Variant) =>
        this.onSignal(name, parameters),
      ),
      proxy.connect('g-properties-changed', (_proxy, changed: GLib.Variant) => this.onPropertiesChanged(changed)),
    ];
    this.connection = { proxy, signalIds };
    const busy = proxy.get_cached_property('Busy');
    this.listener.onBusyChanged(isBoolean(busy) && busy.get_boolean());
  }

  /** Whether the app currently owns its bus name. */
  get running(): boolean {
    return Boolean(this.connection?.proxy.get_name_owner());
  }

  save(): Promise<void> {
    return this.call('Save');
  }

  read(): Promise<void> {
    return this.call('Read');
  }

  destroy(): void {
    this.destroyed = true;
    this.cancellable.cancel();
    const connection = this.connection;
    connection?.signalIds.forEach((id) => connection.proxy.disconnect(id));
    this.connection = undefined;
  }

  private createProxy(): Promise<Gio.DBusProxy> {
    const info = Gio.DBusNodeInfo.new_for_xml(INTERFACE_XML).lookup_interface(INTERFACE_NAME);
    return new Promise((resolve, reject) => {
      Gio.DBusProxy.new_for_bus(
        Gio.BusType.SESSION,
        Gio.DBusProxyFlags.DO_NOT_AUTO_START_AT_CONSTRUCTION,
        info,
        APP_ID,
        OBJECT_PATH,
        INTERFACE_NAME,
        this.cancellable,
        (_source, result) => {
          try {
            resolve(Gio.DBusProxy.new_for_bus_finish(result));
          } catch (error) {
            reject(error);
          }
        },
      );
    });
  }

  private call(method: string): Promise<void> {
    const proxy = this.connection?.proxy;
    if (!proxy) return Promise.reject(new Error('not connected to the sync app'));
    return new Promise((resolve, reject) => {
      proxy.call(method, null, Gio.DBusCallFlags.NONE, -1, this.cancellable, (_source, result) => {
        try {
          proxy.call_finish(result);
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  private onSignal(name: string, parameters: GLib.Variant): void {
    if (name !== 'OperationFinished' || parameters.get_type_string() !== '(ss)') return;
    const [operation, result] = parameters.deepUnpack() as [unknown, unknown];
    if (isOperation(operation) && isOperationResult(result)) {
      this.listener.onFinished(operation, result);
    }
  }

  private onPropertiesChanged(changed: GLib.Variant): void {
    const busy = changed.lookup_value('Busy', new GLib.VariantType('b'));
    if (busy) this.listener.onBusyChanged(busy.get_boolean());
  }
}
