import { SettingsDumpProvider } from '../../../src/app/data/settingsDumpProvider.js';

const makeStore = () => ({
  dump: vi.fn((path: string) => `dump of ${path}`),
  load: vi.fn(),
});

describe('SettingsDumpProvider', () => {
  it('dumps every configured path', () => {
    const store = makeStore();
    expect(new SettingsDumpProvider(['/a/', '/b/'], store).collect()).toEqual({
      '/a/': 'dump of /a/',
      '/b/': 'dump of /b/',
    });
  });

  it('skips paths that cannot be read', () => {
    const store = makeStore();
    store.dump.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(new SettingsDumpProvider(['/a/', '/b/'], store).collect()).toEqual({ '/b/': 'dump of /b/' });
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [settings] cannot read settings under /a/: Error: boom',
    );
  });

  it('loads only configured paths present in the data', () => {
    const store = makeStore();
    new SettingsDumpProvider(['/a/', '/b/', '/c/'], store).apply({ '/a/': 'A', '/c/': 'C', '/evil/': 'X' });
    expect(store.load.mock.calls).toEqual([
      ['/a/', 'A'],
      ['/c/', 'C'],
    ]);
  });

  it('ignores inherited properties', () => {
    const store = makeStore();
    new SettingsDumpProvider(['/a/'], store).apply(Object.create({ '/a/': 'inherited' }));
    expect(store.load).not.toHaveBeenCalled();
  });

  it('continues after a path fails to load', () => {
    const store = makeStore();
    store.load.mockImplementationOnce(() => {
      throw new Error('bad keyfile');
    });
    new SettingsDumpProvider(['/a/', '/b/'], store).apply({ '/a/': 'A', '/b/': 'B' });
    expect(store.load).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [settings] cannot apply settings under /a/: Error: bad keyfile',
    );
  });
});
