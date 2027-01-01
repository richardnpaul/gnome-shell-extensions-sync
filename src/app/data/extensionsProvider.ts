import { EXTENSION_UUID } from '../../shared/dbus.js';
import { logger } from '../../shared/utils.js';
import { GSettingsStore } from '../platform/gsettingsStore.js';
import { InstalledExtension } from '../platform/shellExtensions.js';
import { SettingsStore } from './settingsDumpProvider.js';
import { ExtensionsData, SettingsDump } from './types.js';

const log = logger('extensions');

export interface ExtensionSettingsStore extends SettingsStore {
  schemaPaths(): string[];
}

export interface ShellExtensionsClient {
  listUserExtensions(): Promise<InstalledExtension[]>;
  getExtensionPath(uuid: string): Promise<string | null>;
  install(uuid: string): Promise<boolean>;
  uninstall(uuid: string): Promise<boolean>;
}

export type StoreFactory = (schemaDirectory: string) => ExtensionSettingsStore | null;

const schemaDirectory = (extensionPath: string) => `${extensionPath}/schemas`;

/**
 * Syncs the set of per-user extensions and the settings each one declares.
 * Settings are written only to schema paths declared by that extension's own
 * compiled schemas, and this extension is never touched by a restore.
 */
export class ExtensionsProvider {
  constructor(
    private readonly shell: ShellExtensionsClient,
    private readonly storeFor: StoreFactory = (directory) => GSettingsStore.forDirectory(directory),
  ) {}

  async collect(): Promise<ExtensionsData> {
    const data: ExtensionsData = {};
    for (const { uuid, path } of await this.shell.listUserExtensions()) {
      const settings: SettingsDump = {};
      const store = this.storeFor(schemaDirectory(path));
      for (const schemaPath of store?.schemaPaths() ?? []) {
        try {
          settings[schemaPath] = (store as ExtensionSettingsStore).dump(schemaPath);
        } catch (error) {
          log.warn(`cannot read settings of ${uuid}: ${error}`);
        }
      }
      data[uuid] = settings;
    }
    return data;
  }

  async apply(data: ExtensionsData): Promise<void> {
    const remote = Object.keys(data).filter((uuid) => uuid !== EXTENSION_UUID);
    const installed = (await this.shell.listUserExtensions()).map(({ uuid }) => uuid);

    for (const uuid of installed.filter((uuid) => !remote.includes(uuid))) {
      await this.shell.uninstall(uuid).catch((error) => log.warn(`cannot uninstall ${uuid}: ${error}`));
    }
    for (const uuid of remote.filter((uuid) => !installed.includes(uuid))) {
      await this.install(uuid);
    }
    for (const uuid of remote) {
      await this.applySettings(uuid, data[uuid]);
    }
  }

  private async install(uuid: string): Promise<void> {
    try {
      if (!(await this.shell.install(uuid))) log.debug(`${uuid} was not installed`);
    } catch (error) {
      log.warn(`cannot install ${uuid}: ${error}`);
    }
  }

  private async applySettings(uuid: string, dump: SettingsDump): Promise<void> {
    const entries = Object.entries(dump);
    if (entries.length === 0) return;
    let store: ExtensionSettingsStore | null = null;
    try {
      const path = await this.shell.getExtensionPath(uuid);
      store = path ? this.storeFor(schemaDirectory(path)) : null;
    } catch (error) {
      log.warn(`cannot apply settings of ${uuid}: ${error}`);
    }
    if (!store) return;

    const declared = store.schemaPaths();
    for (const [schemaPath, text] of entries) {
      if (!declared.includes(schemaPath)) {
        log.warn(`skipping settings ${uuid} does not declare`);
        continue;
      }
      try {
        store.load(schemaPath, text);
      } catch (error) {
        log.warn(`cannot apply settings of ${uuid}: ${error}`);
      }
    }
  }
}
