/**
 * The GNOME Shell side of Extensions Sync. It only shows the panel menu and
 * notifications, starts the separate app and talks to it over D-Bus. All sync
 * logic lives in `app/`.
 */
import type Gio from 'gi://Gio';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import { BUSY_ERROR, Operation, OperationResult } from './shared/dbus.js';
import { logger } from './shared/utils.js';
import { AppLauncher } from './shell/appLauncher.js';
import { Notifier } from './shell/notifier.js';
import { StatusMenu } from './shell/statusMenu.js';
import { SyncClient } from './shell/syncClient.js';

const log = logger('extension');

/** What one enable() created; a request only acts while it is still current. */
interface Session {
  launcher: AppLauncher;
  client: SyncClient;
  notifier: Notifier;
}

export default class SyncExtension extends Extension {
  private settings: Gio.Settings | null = null;
  private launcher?: AppLauncher;
  private client?: SyncClient;
  private notifier?: Notifier;
  private statusMenu?: StatusMenu;

  override enable(): void {
    this.initTranslations();
    this.settings = this.getSettings();
    const notifier = new Notifier(this.settings);
    this.notifier = notifier;

    const launcher = new AppLauncher(this.path);
    this.launcher = launcher;
    launcher.start().catch((error) => {
      if (this.launcher === launcher) log.warn(`cannot start the sync app: ${error}`);
    });

    const client = new SyncClient({
      onBusyChanged: (busy) => this.statusMenu?.setBusy(busy),
      onFinished: (operation, result) => this.notifier?.notify(operation, result),
    });
    this.client = client;
    client.connect().catch((error) => log.warn(`cannot connect to the sync app: ${error}`));

    const session: Session = { launcher, client, notifier };
    this.statusMenu = new StatusMenu(this.path, this.settings, {
      upload: () => this.request(Operation.SAVE, session),
      download: () => this.request(Operation.READ, session),
      preferences: () => this.openPreferences(),
    });
  }

  override disable(): void {
    this.statusMenu?.destroy();
    this.statusMenu = undefined;
    this.client?.destroy();
    this.client = undefined;
    // The app finishes any sync in progress, then exits.
    this.launcher?.stop();
    this.launcher = undefined;
    this.notifier = undefined;
    // shexli (EGO-L-005) recognises only `null` as a release for this field.
    this.settings = null;
  }

  private async request(operation: Operation, { launcher, client, notifier }: Session): Promise<void> {
    if (this.launcher !== launcher) return;
    try {
      // Restart the app if it is not running, e.g. after a crash.
      if (!client.running) await launcher.start();
      await (operation === Operation.SAVE ? client.save() : client.read());
    } catch (error) {
      if (this.launcher !== launcher) return; // disabled meanwhile
      if (String(error).includes(BUSY_ERROR)) return;
      log.warn(`${operation} request failed: ${error}`);
      notifier.notify(operation, OperationResult.FAILURE);
    }
  }
}
