import Gio from 'gi://Gio';
import { AppLauncher } from '../../src/shell/appLauncher.js';
import { FakeDBusConnection, FakeSubprocess, fakeNameWatches, setFakeNameOwner } from '../mocks/gio.js';

const EXT = '/home/u/.local/share/gnome-shell/extensions/extensions-sync@richardnpaul.github.com';
const APP_ID = 'org.gnome.Shell.Extensions.ExtensionsSync';

const setup = () => {
  const bus = new FakeDBusConnection();
  bus.call.mockImplementation((...args: unknown[]) => (args[9] as any)(bus, 'quit-result'));
  return { bus, launcher: new AppLauncher(EXT, bus as any) };
};

const settled = async (promise: Promise<unknown>) => {
  let state = 'pending';
  promise.then(
    () => (state = 'resolved'),
    () => (state = 'rejected'),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  return state;
};

describe('AppLauncher', () => {
  it('spawns the bundled app with gjs -m and no shell', () => {
    const { launcher } = setup();
    void launcher.start();
    expect(Gio.Subprocess.new).toHaveBeenCalledWith(['gjs', '-m', `${EXT}/app/main.js`], Gio.SubprocessFlags.NONE);
  });

  it('resolves once the app owns its bus name and stops watching', async () => {
    const { bus, launcher } = setup();
    const started = launcher.start();
    expect(Gio.bus_watch_name_on_connection).toHaveBeenCalledWith(
      bus,
      APP_ID,
      Gio.BusNameWatcherFlags.NONE,
      expect.any(Function),
      expect.any(Function),
    );
    setFakeNameOwner(APP_ID, null);
    expect(await settled(started)).toBe('pending');
    setFakeNameOwner(APP_ID, ':1.7');
    await expect(started).resolves.toBeUndefined();
    expect(fakeNameWatches.size).toBe(0);
  });

  it('shares one spawn between concurrent starts, and spawns again after it settles', async () => {
    const { launcher } = setup();
    const first = launcher.start();
    expect(launcher.start()).toBe(first);
    expect(FakeSubprocess.spawned).toHaveLength(1);
    setFakeNameOwner(APP_ID, ':1.7');
    await first;
    void launcher.start();
    expect(FakeSubprocess.spawned).toHaveLength(2);
  });

  it('resolves when a second copy exits because the app was already running', async () => {
    const { launcher } = setup();
    const started = launcher.start();
    FakeSubprocess.spawned[0].exit(0);
    expect(await settled(started)).toBe('pending');
    setFakeNameOwner(APP_ID, ':1.7');
    await expect(started).resolves.toBeUndefined();
  });

  it('rejects when the app exits before owning its name (exit seen after the name check)', async () => {
    const { launcher } = setup();
    const started = launcher.start();
    setFakeNameOwner(APP_ID, null);
    FakeSubprocess.spawned[0].exit(1);
    await expect(started).rejects.toThrow('the sync app exited with status 1');
    expect(fakeNameWatches.size).toBe(0);
  });

  it('rejects when the app exits before owning its name (exit seen before the name check)', async () => {
    const { launcher } = setup();
    const started = launcher.start();
    FakeSubprocess.spawned[0].exit(3);
    setFakeNameOwner(APP_ID, null);
    await expect(started).rejects.toThrow('the sync app exited with status 3');
  });

  it('ignores the process exit once the app is up', async () => {
    const { launcher } = setup();
    const started = launcher.start();
    setFakeNameOwner(APP_ID, ':1.7');
    await started;
    FakeSubprocess.spawned[0].exit(0);
    setFakeNameOwner(APP_ID, null);
    await expect(started).resolves.toBeUndefined();
  });

  it('rejects and stops watching when gjs cannot be spawned', async () => {
    FakeSubprocess.spawnError = new Error('Failed to execute child process “gjs”');
    const { launcher } = setup();
    await expect(launcher.start()).rejects.toThrow('Failed to execute child process');
    expect(fakeNameWatches.size).toBe(0);
  });

  it('stop asks the running app to quit without auto-starting anything', () => {
    const { bus, launcher } = setup();
    launcher.stop();
    expect(bus.call).toHaveBeenCalledWith(
      APP_ID,
      '/org/gnome/Shell/Extensions/ExtensionsSync',
      APP_ID,
      'Quit',
      null,
      null,
      Gio.DBusCallFlags.NO_AUTO_START,
      -1,
      null,
      expect.any(Function),
    );
    expect(bus.call_finish).toHaveBeenCalledWith('quit-result');
  });

  it('stop ignores an app that is not running', () => {
    const { bus, launcher } = setup();
    bus.call_finish.mockImplementation(() => {
      throw new Error('ServiceUnknown');
    });
    expect(() => launcher.stop()).not.toThrow();
  });

  it('stop kills an app that has not registered yet and abandons the start', async () => {
    const { launcher } = setup();
    const started = launcher.start();
    launcher.stop();
    expect(FakeSubprocess.spawned[0].force_exit).toHaveBeenCalledTimes(1);
    await expect(started).rejects.toThrow('the sync app launch was cancelled');
    expect(fakeNameWatches.size).toBe(0);
  });

  it('stop leaves an app that is already up to quit by itself', async () => {
    const { launcher } = setup();
    const started = launcher.start();
    setFakeNameOwner(APP_ID, ':1.7');
    await started;
    launcher.stop();
    expect(FakeSubprocess.spawned[0].force_exit).not.toHaveBeenCalled();
    // The cancelled wait must not settle (or unwatch) a second time.
    expect(Gio.bus_unwatch_name).toHaveBeenCalledTimes(1);
  });

  it('refuses to start after stop', async () => {
    const { launcher } = setup();
    launcher.stop();
    await expect(launcher.start()).rejects.toThrow('the sync app launch was cancelled');
    expect(Gio.Subprocess.new).not.toHaveBeenCalled();
  });
});
