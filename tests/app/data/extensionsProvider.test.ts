import { ExtensionsProvider } from '../../../src/app/data/extensionsProvider.js';
import { GSettingsStore } from '../../../src/app/platform/gsettingsStore.js';

const SELF = 'extensions-sync@richardnpaul.github.com';

const makeShell = (installed: Array<{ uuid: string; path: string }>) => ({
  listUserExtensions: vi.fn().mockResolvedValue(installed),
  getExtensionPath: vi.fn(async (uuid: string) => `/ext/${uuid}`),
  install: vi.fn().mockResolvedValue(true),
  uninstall: vi.fn().mockResolvedValue(true),
});

const makeStore = (paths: string[]) => ({
  schemaPaths: vi.fn(() => paths),
  dump: vi.fn((path: string) => `dump ${path}`),
  load: vi.fn(),
});

describe('ExtensionsProvider', () => {
  it('uses GSettingsStore.forDirectory by default', async () => {
    const forDirectory = vi.spyOn(GSettingsStore, 'forDirectory').mockReturnValue(null);
    const shell = makeShell([{ uuid: 'a@b', path: '/ext/a@b' }]);
    await expect(new ExtensionsProvider(shell).collect()).resolves.toEqual({ 'a@b': {} });
    expect(forDirectory).toHaveBeenCalledWith('/ext/a@b/schemas');
  });

  describe('collect', () => {
    it('dumps each schema path of each user extension', async () => {
      const stores: Record<string, ReturnType<typeof makeStore> | null> = {
        '/ext/a@b/schemas': makeStore(['/org/gnome/shell/extensions/a/', '/org/gnome/shell/extensions/a2/']),
        '/ext/c@d/schemas': null,
      };
      const shell = makeShell([
        { uuid: 'a@b', path: '/ext/a@b' },
        { uuid: 'c@d', path: '/ext/c@d' },
      ]);
      const result = await new ExtensionsProvider(shell, (dir) => stores[dir]).collect();
      expect(result).toEqual({
        'a@b': {
          '/org/gnome/shell/extensions/a/': 'dump /org/gnome/shell/extensions/a/',
          '/org/gnome/shell/extensions/a2/': 'dump /org/gnome/shell/extensions/a2/',
        },
        'c@d': {},
      });
      expect(console.warn).not.toHaveBeenCalled();
    });

    it('skips schema paths that cannot be dumped', async () => {
      const store = makeStore(['/x/', '/y/']);
      store.dump.mockImplementationOnce(() => {
        throw new Error('boom');
      });
      const result = await new ExtensionsProvider(makeShell([{ uuid: 'a@b', path: '/e' }]), () => store).collect();
      expect(result).toEqual({ 'a@b': { '/y/': 'dump /y/' } });
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [extensions] cannot read settings of a@b: Error: boom',
      );
    });
  });

  describe('apply', () => {
    it('uninstalls local extensions missing from the backup and installs missing ones', async () => {
      const shell = makeShell([
        { uuid: 'keep@x', path: '/ext/keep@x' },
        { uuid: 'drop@x', path: '/ext/drop@x' },
      ]);
      await new ExtensionsProvider(shell, () => null).apply({ 'keep@x': {}, 'new@x': {} });
      expect(shell.uninstall.mock.calls).toEqual([['drop@x']]);
      expect(shell.install.mock.calls).toEqual([['new@x']]);
    });

    it('never uninstalls, installs or configures this extension (credential hijack defence)', async () => {
      const shell = makeShell([{ uuid: 'a@b', path: '/ext/a@b' }]);
      const store = makeStore(['/org/gnome/shell/extensions/extensions-sync/']);
      await new ExtensionsProvider(shell, () => store).apply({
        'a@b': {},
        [SELF]: { '/org/gnome/shell/extensions/extensions-sync/': "[/]\ngithub-user-token='attacker'\n" },
      });
      expect(shell.install).not.toHaveBeenCalledWith(SELF);
      expect(shell.getExtensionPath).not.toHaveBeenCalledWith(SELF);
      expect(store.load).not.toHaveBeenCalled();
    });

    it('installs sequentially so the Shell shows one confirmation at a time', async () => {
      const order: string[] = [];
      const shell = makeShell([]);
      shell.install.mockImplementation(async (uuid: string) => {
        order.push(`start ${uuid}`);
        await Promise.resolve();
        order.push(`end ${uuid}`);
        return true;
      });
      await new ExtensionsProvider(shell, () => null).apply({ 'a@x': {}, 'b@x': {} });
      expect(order).toEqual(['start a@x', 'end a@x', 'start b@x', 'end b@x']);
    });

    it('applies settings only to schema paths the extension itself declares', async () => {
      const store = makeStore(['/org/gnome/shell/extensions/a/']);
      const shell = makeShell([{ uuid: 'a@b', path: '/ext/a@b' }]);
      const storeFor = vi.fn(() => store);
      await new ExtensionsProvider(shell, storeFor).apply({
        'a@b': {
          '/org/gnome/shell/extensions/a/': 'mine',
          '/org/gnome/desktop/interface/': 'not mine',
        },
      });
      expect(storeFor).toHaveBeenCalledWith('/ext/a@b/schemas');
      expect(store.load.mock.calls).toEqual([['/org/gnome/shell/extensions/a/', 'mine']]);
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [extensions] skipping settings a@b does not declare',
      );
    });

    it('applies settings after installing the extension', async () => {
      const shell = makeShell([]);
      const store = makeStore(['/p/']);
      const events: string[] = [];
      shell.install.mockImplementation(async () => {
        events.push('install');
        return true;
      });
      store.load.mockImplementation(() => events.push('load'));
      await new ExtensionsProvider(shell, () => store).apply({ 'a@b': { '/p/': 'x' } });
      expect(events).toEqual(['install', 'load']);
    });

    it('skips settings when the extension is not installed', async () => {
      const shell = makeShell([]);
      shell.getExtensionPath.mockResolvedValue(null);
      const storeFor = vi.fn();
      await new ExtensionsProvider(shell, storeFor).apply({ 'a@b': { '/p/': 'x' } });
      expect(storeFor).not.toHaveBeenCalled();
    });

    it('skips settings when the extension has no compiled schemas', async () => {
      const shell = makeShell([{ uuid: 'a@b', path: '/ext/a@b' }]);
      await expect(new ExtensionsProvider(shell, () => null).apply({ 'a@b': { '/p/': 'x' } })).resolves.toBeUndefined();
    });

    it('does not look up extensions that have no settings in the backup', async () => {
      const shell = makeShell([{ uuid: 'a@b', path: '/ext/a@b' }]);
      await new ExtensionsProvider(shell, () => null).apply({ 'a@b': {} });
      expect(shell.getExtensionPath).not.toHaveBeenCalled();
    });

    it('continues after individual install, uninstall, lookup and load failures', async () => {
      const shell = makeShell([{ uuid: 'drop@x', path: '/d' }]);
      shell.uninstall.mockRejectedValue(new Error('uninstall failed'));
      shell.install.mockRejectedValueOnce(new Error('install failed'));
      shell.getExtensionPath.mockRejectedValueOnce(new Error('lookup failed'));
      const store = makeStore(['/p/', '/q/']);
      store.load.mockImplementationOnce(() => {
        throw new Error('load failed');
      });

      await new ExtensionsProvider(shell, () => store).apply({
        'a@x': { '/p/': '1' },
        'b@x': { '/p/': '2', '/q/': '3' },
      });

      expect(shell.install.mock.calls).toEqual([['a@x'], ['b@x']]);
      expect(store.load.mock.calls).toEqual([
        ['/p/', '2'],
        ['/q/', '3'],
      ]);
      const warnings = vi.mocked(console.warn).mock.calls.map(([message]) => message);
      expect(warnings).toEqual([
        '[extensions-sync] [extensions] cannot uninstall drop@x: Error: uninstall failed',
        '[extensions-sync] [extensions] cannot install a@x: Error: install failed',
        '[extensions-sync] [extensions] cannot apply settings of a@x: Error: lookup failed',
        '[extensions-sync] [extensions] cannot apply settings of b@x: Error: load failed',
      ]);
    });

    it('logs when the user declines an install', async () => {
      const shell = makeShell([]);
      shell.install.mockResolvedValue(false);
      await new ExtensionsProvider(shell, () => null).apply({ 'a@x': {} });
      expect(console.debug).toHaveBeenCalledWith('[extensions-sync] [extensions] a@x was not installed');
    });
  });
});
