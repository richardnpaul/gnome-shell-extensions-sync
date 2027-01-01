/**
 * Starts the Extensions Sync app as a separate GJS process and asks it to
 * quit. The app is a bundled module run with `gjs -m`, never through a shell,
 * and the extension only ever talks to it over D-Bus.
 */
import Gio from 'gi://Gio';
import { APP_ID, INTERFACE_NAME, OBJECT_PATH } from '../shared/dbus.js';

export class AppLauncher {
  private readonly cancellable = new Gio.Cancellable();
  private starting?: Promise<void>;
  private pending?: Gio.Subprocess;

  constructor(
    private readonly extensionPath: string,
    private readonly bus: Gio.DBusConnection = Gio.DBus.session,
  ) {}

  /** Spawns the app, sharing a start already in progress. Resolves once the app owns its bus name. */
  start(): Promise<void> {
    this.starting ??= this.launch().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  /**
   * Asks the running app to quit after any sync in progress, and kills a copy
   * that was spawned but has not registered on the bus yet.
   */
  stop(): void {
    // Kill first: cancelling settles the start, which forgets the process.
    this.pending?.force_exit();
    this.cancellable.cancel();
    this.bus.call(
      APP_ID,
      OBJECT_PATH,
      INTERFACE_NAME,
      'Quit',
      null,
      null,
      Gio.DBusCallFlags.NO_AUTO_START,
      -1,
      null,
      (connection, result) => {
        try {
          (connection as Gio.DBusConnection).call_finish(result);
        } catch {
          // The app was not running: there is nothing to stop.
        }
      },
    );
  }

  private launch(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.cancellable.is_cancelled()) {
        reject(new Error('the sync app launch was cancelled'));
        return;
      }

      // A unique Gio.Application: if a copy is already running, the new
      // process exits at once and the name is already owned. So a failed
      // start is an exit while the name has no owner, in either order.
      let exitError: Error | undefined;
      let nameUnowned = false;
      let watchId = 0;
      const settle = (error?: Error) => {
        if (!watchId) return;
        Gio.bus_unwatch_name(watchId);
        watchId = 0;
        this.pending = undefined;
        if (error) reject(error);
        else resolve();
      };

      watchId = Gio.bus_watch_name_on_connection(
        this.bus,
        APP_ID,
        Gio.BusNameWatcherFlags.NONE,
        () => settle(),
        () => {
          nameUnowned = true;
          if (exitError) settle(exitError);
        },
      );

      let proc: Gio.Subprocess;
      try {
        proc = Gio.Subprocess.new(['gjs', '-m', `${this.extensionPath}/app/main.js`], Gio.SubprocessFlags.NONE);
      } catch (error) {
        settle(error as Error);
        return;
      }
      this.pending = proc;
      proc.wait_async(this.cancellable, (_source, result) => {
        try {
          proc.wait_finish(result);
        } catch {
          settle(new Error('the sync app launch was cancelled'));
          return;
        }
        exitError = new Error(`the sync app exited with status ${proc.get_exit_status()}`);
        if (nameUnowned) settle(exitError);
      });
    });
  }
}
