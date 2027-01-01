import SyncExtension from '../src/extension.js';
import { Operation, OperationResult } from '../src/shared/dbus.js';

const mocks = vi.hoisted(() => ({
  launcher: { start: vi.fn(), stop: vi.fn() },
  client: { connect: vi.fn(), save: vi.fn(), read: vi.fn(), destroy: vi.fn(), running: true },
  menu: { setBusy: vi.fn(), destroy: vi.fn() },
  notifier: { notify: vi.fn() },
  ctor: { launcher: vi.fn(), client: vi.fn(), menu: vi.fn(), notifier: vi.fn() },
}));

vi.mock('../src/shell/appLauncher.js', () => ({
  AppLauncher: vi.fn(function (path: string) {
    mocks.ctor.launcher(path);
    return mocks.launcher;
  }),
}));
vi.mock('../src/shell/syncClient.js', () => ({
  SyncClient: vi.fn(function (listener: unknown) {
    mocks.ctor.client(listener);
    return mocks.client;
  }),
}));
vi.mock('../src/shell/statusMenu.js', () => ({
  StatusMenu: vi.fn(function (path: string, settings: unknown, actions: unknown) {
    mocks.ctor.menu(path, settings, actions);
    return mocks.menu;
  }),
}));
vi.mock('../src/shell/notifier.js', () => ({
  Notifier: vi.fn(function (settings: unknown) {
    mocks.ctor.notifier(settings);
    return mocks.notifier;
  }),
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const enable = () => {
  const extension = new SyncExtension({ path: '/ext', uuid: 'extensions-sync@richardnpaul.github.com' } as any);
  extension.enable();
  const actions = mocks.ctor.menu.mock.calls[0][2];
  const listener = mocks.ctor.client.mock.calls[0][0];
  return { extension, actions, listener };
};

beforeEach(() => {
  mocks.launcher.start.mockResolvedValue(undefined);
  mocks.client.connect.mockResolvedValue(undefined);
  mocks.client.save.mockResolvedValue(undefined);
  mocks.client.read.mockResolvedValue(undefined);
  mocks.client.running = true;
});

describe('SyncExtension', () => {
  it('does nothing in the constructor', () => {
    new SyncExtension({ path: '/ext' } as any);
    expect(mocks.ctor.launcher).not.toHaveBeenCalled();
    expect(mocks.ctor.menu).not.toHaveBeenCalled();
  });

  it('enable wires translations, settings, launcher, client, notifier and menu, and starts the app', () => {
    const { extension } = enable();
    const settings = (extension as any).settings;
    expect((extension as any).initTranslations).toHaveBeenCalled();
    expect(mocks.ctor.launcher).toHaveBeenCalledWith('/ext');
    expect(mocks.launcher.start).toHaveBeenCalledTimes(1);
    expect(mocks.client.connect).toHaveBeenCalled();
    expect(mocks.ctor.notifier).toHaveBeenCalledWith(settings);
    expect(mocks.ctor.menu).toHaveBeenCalledWith('/ext', settings, expect.anything());
  });

  it('forwards busy changes to the menu and results to the notifier', () => {
    const { listener } = enable();
    listener.onBusyChanged(true);
    expect(mocks.menu.setBusy).toHaveBeenCalledWith(true);
    listener.onFinished(Operation.READ, OperationResult.SUCCESS);
    expect(mocks.notifier.notify).toHaveBeenCalledWith(Operation.READ, OperationResult.SUCCESS);
  });

  it('ignores client events after disable', () => {
    const { extension, listener } = enable();
    extension.disable();
    listener.onBusyChanged(true);
    listener.onFinished(Operation.READ, OperationResult.SUCCESS);
    expect(mocks.menu.setBusy).not.toHaveBeenCalled();
    expect(mocks.notifier.notify).not.toHaveBeenCalled();
  });

  it('upload and download call the running app directly', async () => {
    const { actions } = enable();
    await actions.upload();
    await actions.download();
    expect(mocks.client.save).toHaveBeenCalledTimes(1);
    expect(mocks.client.read).toHaveBeenCalledTimes(1);
    expect(mocks.launcher.start).toHaveBeenCalledTimes(1);
    expect(mocks.notifier.notify).not.toHaveBeenCalled();
  });

  it('starts the app first when it is not running, then calls it', async () => {
    const { actions } = enable();
    mocks.client.running = false;
    const started = deferred();
    mocks.launcher.start.mockReturnValue(started.promise);
    const request = actions.upload();
    await flush();
    expect(mocks.launcher.start).toHaveBeenCalledTimes(2);
    expect(mocks.client.save).not.toHaveBeenCalled();
    started.resolve();
    await request;
    expect(mocks.client.save).toHaveBeenCalledTimes(1);
  });

  it('notifies a failure when the app cannot be started', async () => {
    const { actions } = enable();
    mocks.client.running = false;
    mocks.launcher.start.mockRejectedValue(new Error('the sync app exited with status 1'));
    await actions.download();
    expect(mocks.client.read).not.toHaveBeenCalled();
    expect(mocks.notifier.notify).toHaveBeenCalledWith(Operation.READ, OperationResult.FAILURE);
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [extension] read request failed: Error: the sync app exited with status 1',
    );
  });

  it('notifies a failure when the app call fails', async () => {
    const { actions } = enable();
    mocks.client.read.mockRejectedValue(new Error('ServiceUnknown'));
    await actions.download();
    expect(mocks.notifier.notify).toHaveBeenCalledWith(Operation.READ, OperationResult.FAILURE);
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [extension] read request failed: Error: ServiceUnknown',
    );
  });

  it('stays quiet when the app is already busy', async () => {
    const { actions } = enable();
    mocks.client.save.mockRejectedValue(
      new Error('GDBus.Error:org.gnome.Shell.Extensions.ExtensionsSync.Error.Busy: in progress'),
    );
    await actions.upload();
    expect(mocks.notifier.notify).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('opens preferences from the menu', () => {
    const { extension, actions } = enable();
    actions.preferences();
    expect((extension as any).openPreferences).toHaveBeenCalled();
  });

  it('ignores menu actions after disable', async () => {
    const { extension, actions } = enable();
    extension.disable();
    await actions.upload();
    expect(mocks.client.save).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('drops a failure that arrives after disable, without logging or notifying', async () => {
    const { extension, actions } = enable();
    const call = deferred();
    mocks.client.save.mockReturnValue(call.promise);
    const request = actions.upload();
    await flush();
    extension.disable();
    call.reject(new Error('ServiceUnknown'));
    await expect(request).resolves.toBeUndefined();
    expect(mocks.notifier.notify).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('logs start and connection failures without throwing', async () => {
    mocks.launcher.start.mockRejectedValue(new Error('gjs not found'));
    mocks.client.connect.mockRejectedValue(new Error('no bus'));
    enable();
    await flush();
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [extension] cannot start the sync app: Error: gjs not found',
    );
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [extension] cannot connect to the sync app: Error: no bus',
    );
  });

  it('does not log a start abandoned by disable', async () => {
    const started = deferred();
    mocks.launcher.start.mockReturnValue(started.promise);
    const { extension } = enable();
    extension.disable();
    started.reject(new Error('the sync app launch was cancelled'));
    await flush();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('disable tears everything down and asks the app to quit', () => {
    const { extension } = enable();
    extension.disable();
    expect(mocks.menu.destroy).toHaveBeenCalled();
    expect(mocks.client.destroy).toHaveBeenCalled();
    expect(mocks.launcher.stop).toHaveBeenCalledTimes(1);
    expect((extension as any).settings).toBeNull();
    expect((extension as any).statusMenu).toBeUndefined();
    expect((extension as any).client).toBeUndefined();
    expect((extension as any).launcher).toBeUndefined();
    expect((extension as any).notifier).toBeUndefined();
  });

  it('disable without enable is safe', () => {
    expect(() => new SyncExtension({ path: '/ext' } as any).disable()).not.toThrow();
  });
});
