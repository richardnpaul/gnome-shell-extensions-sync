import Gio from 'gi://Gio';
import { CredentialMigrator } from '../shared/credentials/credentialMigration.js';
import { SecretCredentialStore } from '../shared/credentials/secretCredentialStore.js';
import { SETTINGS_SCHEMA_ID } from '../shared/settings.js';
import { SyncApplication } from './application.js';
import { ExtensionsProvider } from './data/extensionsProvider.js';
import { DataRegistry } from './data/index.js';
import { KEYBINDING_PATHS, TWEAK_PATHS } from './data/paths.js';
import { SettingsDumpProvider } from './data/settingsDumpProvider.js';
import { GSettingsStore } from './platform/gsettingsStore.js';
import { ShellExtensions } from './platform/shellExtensions.js';
import { Soup3Transport } from './platform/soup3Transport.js';
import { createRemoteProvider } from './remote/index.js';
import { SyncEngine } from './syncEngine.js';
import { ApplicationHold, SyncService } from './syncService.js';

/** `<extension>/app/main.js` → `<extension>`. */
export const extensionDirectory = (moduleUri: string): Gio.File =>
  Gio.File.new_for_uri(moduleUri).get_parent()!.get_parent()!;

export const loadExtensionSettings = (directory: Gio.File): Gio.Settings => {
  const source = Gio.SettingsSchemaSource.new_from_directory(
    directory.get_child('schemas').get_path()!,
    Gio.SettingsSchemaSource.get_default(),
    false,
  );
  const schema = source.lookup(SETTINGS_SCHEMA_ID, false);
  if (!schema) throw new Error(`schema ${SETTINGS_SCHEMA_ID} not found`);
  return new Gio.Settings({ settings_schema: schema });
};

export const createEngine = (settings: Gio.Settings): SyncEngine => {
  const credentials = new SecretCredentialStore();
  const migration = new CredentialMigrator(settings, credentials).migrate();
  const store = GSettingsStore.forDefaultSource();
  const http = new Soup3Transport();
  const data = new DataRegistry(settings, {
    extensions: new ExtensionsProvider(new ShellExtensions()),
    keybindings: new SettingsDumpProvider(KEYBINDING_PATHS, store),
    tweaks: new SettingsDumpProvider(TWEAK_PATHS, store),
  });
  return new SyncEngine({
    ready: () => migration,
    createRemote: () => createRemoteProvider(settings, credentials, http),
    data,
  });
};

export const run = (moduleUri: string, argv: string[]): Promise<number> => {
  const engine = createEngine(loadExtensionSettings(extensionDirectory(moduleUri)));
  return new SyncApplication((app: ApplicationHold) => new SyncService(engine, app)).runAsync(argv);
};
