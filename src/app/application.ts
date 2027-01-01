import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import { APP_ID, OBJECT_PATH } from '../shared/dbus.js';
import { ApplicationHold } from './syncService.js';

/** The app quits if this name disappears after it was seen, so it cannot outlive GNOME Shell. */
const SHELL_BUS_NAME = 'org.gnome.Shell';

export interface ExportableService {
  export(connection: Gio.DBusConnection, objectPath: string): void;
  unexport(): void;
  requestQuit(): void;
}

export type ServiceFactory = (app: ApplicationHold) => ExportableService;

/**
 * The app process. The extension spawns it in `enable()` and asks it to quit
 * over D-Bus in `disable()`. Being a unique Gio.Application, a second copy
 * only activates the running one and exits.
 *
 * The service is exported in `dbus_register`, which runs before the
 * application owns its bus name, so a client that sees the name always finds
 * the interface.
 */
export const SyncApplication = GObject.registerClass(
  class SyncApplication extends Gio.Application {
    private service?: ExportableService;
    private shellWatchId = 0;
    private shellSeen = false;
    private readonly createService: ServiceFactory;

    constructor(createService: ServiceFactory) {
      super({ application_id: APP_ID, flags: Gio.ApplicationFlags.DEFAULT_FLAGS });
      this.createService = createService;
    }

    // Only the primary instance starts up. It keeps running until asked to quit.
    override vfunc_startup(): void {
      super.vfunc_startup();
      this.hold();
      this.shellWatchId = Gio.bus_watch_name(
        Gio.BusType.SESSION,
        SHELL_BUS_NAME,
        Gio.BusNameWatcherFlags.NONE,
        () => {
          this.shellSeen = true;
        },
        () => {
          if (this.shellSeen) this.requestQuit();
        },
      );
    }

    override vfunc_shutdown(): void {
      if (this.shellWatchId) Gio.bus_unwatch_name(this.shellWatchId);
      this.shellWatchId = 0;
      super.vfunc_shutdown();
    }

    override vfunc_dbus_register(connection: Gio.DBusConnection, objectPath: string): boolean {
      this.service = this.createService(this);
      this.service.export(connection, OBJECT_PATH);
      return super.vfunc_dbus_register(connection, objectPath);
    }

    override vfunc_dbus_unregister(connection: Gio.DBusConnection, objectPath: string): void {
      this.service?.unexport();
      this.service = undefined;
      super.vfunc_dbus_unregister(connection, objectPath);
    }

    // Nothing to show: a second instance activating this one is a no-op.
    override vfunc_activate(): void {}

    private requestQuit(): void {
      if (this.service) this.service.requestQuit();
      else this.quit();
    }
  },
);
