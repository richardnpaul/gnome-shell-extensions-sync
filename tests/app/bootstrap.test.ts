import Gio from 'gi://Gio';
import { createEngine, extensionDirectory, loadExtensionSettings, run } from '../../src/app/bootstrap.js';
import { KEYBINDING_PATHS, TWEAK_PATHS } from '../../src/app/data/paths.js';
import {
  FakeApplication,
  FakeExportedObject,
  FakeFile,
  FakeSettings,
  FakeSettingsSchema,
  FakeSettingsSchemaSource,
} from '../mocks/gio.js';

const mocks = vi.hoisted(() => ({
  migrate: vi.fn(),
  createRemoteProvider: vi.fn(),
  dataRegistry: vi.fn(),
  extensionsProvider: vi.fn(),
  settingsDumpProvider: vi.fn(),
}));

vi.mock('../../src/shared/credentials/credentialMigration.js', () => ({
  CredentialMigrator: vi.fn(function (this: any, settings: unknown, store: unknown) {
    this.settings = settings;
    this.store = store;
    this.migrate = mocks.migrate;
  }),
}));
vi.mock('../../src/shared/credentials/secretCredentialStore.js', () => ({
  SecretCredentialStore: vi.fn(function (this: any) {
    this.kind = 'secret';
  }),
}));
vi.mock('../../src/app/remote/index.js', () => ({ createRemoteProvider: mocks.createRemoteProvider }));
vi.mock('../../src/app/data/index.js', () => ({
  DataRegistry: vi.fn(function (this: any, settings: unknown, providers: unknown) {
    mocks.dataRegistry(settings, providers);
    this.collect = vi.fn().mockResolvedValue({});
    this.apply = vi.fn().mockResolvedValue(undefined);
  }),
}));
vi.mock('../../src/app/data/extensionsProvider.js', () => ({
  ExtensionsProvider: vi.fn(function (this: any, shell: unknown) {
    mocks.extensionsProvider(shell);
  }),
}));
vi.mock('../../src/app/data/settingsDumpProvider.js', () => ({
  SettingsDumpProvider: vi.fn(function (this: any, paths: unknown, store: unknown) {
    mocks.settingsDumpProvider(paths, store);
    this.paths = paths;
  }),
}));

const SCHEMA = new FakeSettingsSchema(
  'org.gnome.shell.extensions.extensions-sync',
  '/org/gnome/shell/extensions/extensions-sync/',
  {},
);

const installSource = (schemas = [SCHEMA]) => {
  const source = new FakeSettingsSchemaSource(schemas);
  vi.mocked(Gio.SettingsSchemaSource.new_from_directory).mockReturnValue(source);
  vi.mocked(Gio.SettingsSchemaSource.get_default).mockReturnValue(new FakeSettingsSchemaSource([]));
};

describe('app bootstrap', () => {
  it('resolves the extension directory from the app module URI', () => {
    const dir = extensionDirectory('file:///ext/app/main.js');
    expect(dir.get_path()).toBe('/ext');
  });

  it('loads the extension settings from its own schemas directory', () => {
    installSource();
    const settings = loadExtensionSettings(new FakeFile('/ext') as any) as unknown as FakeSettings;
    expect(Gio.SettingsSchemaSource.new_from_directory).toHaveBeenCalledWith(
      '/ext/schemas',
      Gio.SettingsSchemaSource.get_default(),
      false,
    );
    expect(settings.schema).toBe(SCHEMA);
  });

  it('fails when the extension schema is missing', () => {
    installSource([]);
    expect(() => loadExtensionSettings(new FakeFile('/ext') as any)).toThrow(
      'schema org.gnome.shell.extensions.extensions-sync not found',
    );
  });

  it('uses only the schema shipped with the extension, never a copy from the parent source', () => {
    vi.mocked(Gio.SettingsSchemaSource.new_from_directory).mockReturnValue(
      new FakeSettingsSchemaSource([], new FakeSettingsSchemaSource([SCHEMA])),
    );
    expect(() => loadExtensionSettings(new FakeFile('/ext') as any)).toThrow(
      'schema org.gnome.shell.extensions.extensions-sync not found',
    );
  });

  it('wires the engine with migration, keyring credentials and data providers', async () => {
    installSource([]);
    const settings = new FakeSettings();
    const remote = { name: 'r', upload: vi.fn(), download: vi.fn().mockResolvedValue({}) };
    mocks.createRemoteProvider.mockReturnValue(remote);
    let finishMigration!: () => void;
    mocks.migrate.mockReturnValue(new Promise<void>((resolve) => (finishMigration = resolve)));

    const engine = createEngine(settings as any);

    expect(mocks.migrate).toHaveBeenCalledTimes(1);
    expect(mocks.settingsDumpProvider).toHaveBeenCalledWith(KEYBINDING_PATHS, expect.anything());
    expect(mocks.settingsDumpProvider).toHaveBeenCalledWith(TWEAK_PATHS, expect.anything());
    const stores = mocks.settingsDumpProvider.mock.calls.map(([, store]) => store);
    expect(stores[0]).toBe(stores[1]);
    expect(mocks.extensionsProvider.mock.calls[0][0].constructor.name).toBe('ShellExtensions');
    const [registrySettings, providers] = mocks.dataRegistry.mock.calls[0];
    expect(registrySettings).toBe(settings);
    expect(providers.keybindings.paths).toBe(KEYBINDING_PATHS);
    expect(providers.tweaks.paths).toBe(TWEAK_PATHS);

    const saving = engine.save();
    await Promise.resolve();
    expect(mocks.createRemoteProvider).not.toHaveBeenCalled();
    finishMigration();
    await saving;
    const [remoteSettings, credentials, http] = mocks.createRemoteProvider.mock.calls[0];
    expect(remoteSettings).toBe(settings);
    expect(credentials.kind).toBe('secret');
    expect(http.constructor.name).toBe('Soup3Transport');
    expect(remote.upload).toHaveBeenCalledWith({});
  });

  it('runs the application with the given argv', async () => {
    installSource();
    mocks.migrate.mockResolvedValue(undefined);
    FakeApplication.instances = [];
    const status = await run('file:///ext/app/main.js', ['/usr/bin/gjs', '--gapplication-service']);
    expect(status).toBe(0);
    const app = FakeApplication.instances[0];
    expect(app.runAsync).toHaveBeenCalledWith(['/usr/bin/gjs', '--gapplication-service']);
    expect((app.props as any).application_id).toBe('org.gnome.Shell.Extensions.ExtensionsSync');
  });

  it('exports a sync service bound to the application when it registers on the bus', async () => {
    installSource();
    mocks.migrate.mockResolvedValue(undefined);
    FakeApplication.instances = [];
    await run('file:///ext/app/main.js', ['/usr/bin/gjs']);
    const app = FakeApplication.instances[0] as any;
    const connection = {};
    app.vfunc_dbus_register(connection, '/org/gnome/Shell/Extensions/ExtensionsSync');
    const exported = vi.mocked(FakeExportedObject.wrapJSObject).mock.results[0].value as FakeExportedObject;
    expect(exported.impl.constructor.name).toBe('SyncService');
    expect(exported.export).toHaveBeenCalledWith(connection, '/org/gnome/Shell/Extensions/ExtensionsSync');
  });
});
