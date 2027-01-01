import Gio from 'gi://Gio';
import { SyncClient } from '../../src/shell/syncClient.js';
import { FakeCancellable, FakeDBusProxy } from '../mocks/gio.js';
import { FakeVariant } from '../mocks/glib.js';

const listener = () => ({ onBusyChanged: vi.fn(), onFinished: vi.fn() });

const setup = async (cached: Record<string, FakeVariant> = {}) => {
  const proxy = new FakeDBusProxy();
  for (const [name, value] of Object.entries(cached)) proxy.cached.set(name, value);
  vi.mocked(FakeDBusProxy.new_for_bus).mockImplementation((...args: unknown[]) => (args[7] as any)(null, 'r'));
  vi.mocked(FakeDBusProxy.new_for_bus_finish).mockReturnValue(proxy);
  const events = listener();
  const client = new SyncClient(events);
  await client.connect();
  return { proxy, events, client };
};

const signal = (name: string, value: FakeVariant): [string, string, FakeVariant] => [':1.5', name, value];

describe('SyncClient', () => {
  it('creates the proxy asynchronously without auto-starting the app', async () => {
    await setup();
    const [busType, flags, info, name, path, iface, cancellable] = vi.mocked(FakeDBusProxy.new_for_bus).mock.calls[0];
    expect(busType).toBe(Gio.BusType.SESSION);
    expect(flags).toBe(Gio.DBusProxyFlags.DO_NOT_AUTO_START_AT_CONSTRUCTION);
    expect((info as any).name).toBe('org.gnome.Shell.Extensions.ExtensionsSync');
    expect((info as any).xml).toContain('<signal name="OperationFinished">');
    expect([name, path, iface]).toEqual([
      'org.gnome.Shell.Extensions.ExtensionsSync',
      '/org/gnome/Shell/Extensions/ExtensionsSync',
      'org.gnome.Shell.Extensions.ExtensionsSync',
    ]);
    expect(cancellable).toBeInstanceOf(FakeCancellable);
    expect(FakeDBusProxy.new_for_bus_finish).toHaveBeenCalledWith('r');
  });

  it('reports the initial busy state from the cached property', async () => {
    const { events } = await setup({ Busy: new FakeVariant('b', true) });
    expect(events.onBusyChanged).toHaveBeenCalledWith(true);
  });

  it('reports not busy when the app is not running', async () => {
    const { events } = await setup();
    expect(events.onBusyChanged).toHaveBeenCalledWith(false);
  });

  it('ignores a cached Busy property of the wrong type', async () => {
    const { events } = await setup({ Busy: new FakeVariant('s', 'yes') });
    expect(events.onBusyChanged).toHaveBeenCalledWith(false);
  });

  it('forwards Busy property changes', async () => {
    const { proxy, events } = await setup();
    proxy.emit('g-properties-changed', new FakeVariant('a{sv}', { Busy: new FakeVariant('b', true) }), []);
    expect(events.onBusyChanged).toHaveBeenLastCalledWith(true);
  });

  it('ignores property changes without a boolean Busy', async () => {
    const { proxy, events } = await setup();
    events.onBusyChanged.mockClear();
    proxy.emit('g-properties-changed', new FakeVariant('a{sv}', { Other: new FakeVariant('b', true) }), []);
    proxy.emit('g-properties-changed', new FakeVariant('a{sv}', { Busy: new FakeVariant('s', 'true') }), []);
    expect(events.onBusyChanged).not.toHaveBeenCalled();
  });

  it('forwards valid OperationFinished signals', async () => {
    const { proxy, events } = await setup();
    proxy.emit('g-signal', ...signal('OperationFinished', new FakeVariant('(ss)', ['save', 'success'])));
    proxy.emit('g-signal', ...signal('OperationFinished', new FakeVariant('(ss)', ['read', 'failure'])));
    expect(events.onFinished.mock.calls).toEqual([
      ['save', 'success'],
      ['read', 'failure'],
    ]);
  });

  it.each([
    ['OtherSignal', new FakeVariant('(ss)', ['save', 'success'])],
    ['OperationFinished', new FakeVariant('(s)', ['save'])],
    ['OperationFinished', new FakeVariant('as', ['save', 'success'])],
    ['OperationFinished', new FakeVariant('(ss)', ['delete', 'success'])],
    ['OperationFinished', new FakeVariant('(ss)', ['save', '<b>You have been hacked</b>'])],
  ])('ignores unexpected signal %s %j', async (name, value) => {
    const { proxy, events } = await setup();
    proxy.emit('g-signal', ':1.5', name, value);
    expect(events.onFinished).not.toHaveBeenCalled();
  });

  it.each([
    ['save', 'Save'],
    ['read', 'Read'],
  ] as const)('%s calls %s on the app (auto-starting it)', async (method, dbusMethod) => {
    const { proxy, client } = await setup();
    proxy.call.mockImplementation((...args: unknown[]) => (args[5] as any)(proxy, 'call-result'));
    await client[method]();
    const [name, params, flags, timeout, cancellable] = proxy.call.mock.calls[0];
    expect([name, params, flags, timeout]).toEqual([dbusMethod, null, Gio.DBusCallFlags.NONE, -1]);
    expect(cancellable).toBeInstanceOf(FakeCancellable);
    expect(proxy.call_finish).toHaveBeenCalledWith('call-result');
  });

  it('rejects when the call fails', async () => {
    const { proxy, client } = await setup();
    proxy.call.mockImplementation((...args: unknown[]) => (args[5] as any)(proxy, 'r'));
    proxy.call_finish.mockImplementation(() => {
      throw new Error('ServiceUnknown');
    });
    await expect(client.save()).rejects.toThrow('ServiceUnknown');
  });

  it('rejects calls before connecting', async () => {
    await expect(new SyncClient(listener()).read()).rejects.toThrow('not connected to the sync app');
  });

  it('propagates proxy creation errors', async () => {
    vi.mocked(FakeDBusProxy.new_for_bus).mockImplementation((...args: unknown[]) => (args[7] as any)(null, 'r'));
    vi.mocked(FakeDBusProxy.new_for_bus_finish).mockImplementation(() => {
      throw new Error('no bus');
    });
    await expect(new SyncClient(listener()).connect()).rejects.toThrow('no bus');
  });

  it('destroy cancels pending work and disconnects all signals', async () => {
    const { proxy, client, events } = await setup();
    const cancellable = vi.mocked(FakeDBusProxy.new_for_bus).mock.calls[0][6] as FakeCancellable;
    client.destroy();
    expect(cancellable.cancel).toHaveBeenCalled();
    expect(proxy.handlerCount()).toBe(0);
    await expect(client.save()).rejects.toThrow('not connected to the sync app');
    events.onFinished.mockClear();
    proxy.emit('g-signal', ':1.5', 'OperationFinished', new FakeVariant('(ss)', ['save', 'success']));
    expect(events.onFinished).not.toHaveBeenCalled();
    client.destroy();
  });

  it('reports whether the app currently owns its bus name', async () => {
    const { proxy, client } = await setup();
    expect(client.running).toBe(false);
    proxy.nameOwner = ':1.7';
    expect(client.running).toBe(true);
    client.destroy();
    expect(client.running).toBe(false);
  });

  it('reports not running before it is connected', () => {
    expect(new SyncClient(listener()).running).toBe(false);
  });

  it('can be destroyed before it ever connected', () => {
    const client = new SyncClient(listener());
    expect(() => client.destroy()).not.toThrow();
  });

  it('drops a proxy that arrives after destroy', async () => {
    const proxy = new FakeDBusProxy();
    let finish!: () => void;
    vi.mocked(FakeDBusProxy.new_for_bus).mockImplementation((...args: unknown[]) => {
      finish = () => (args[7] as any)(null, 'r');
    });
    vi.mocked(FakeDBusProxy.new_for_bus_finish).mockReturnValue(proxy);
    const events = listener();
    const client = new SyncClient(events);
    const connecting = client.connect();
    client.destroy();
    finish();
    await connecting;
    expect(proxy.handlerCount()).toBe(0);
    expect(events.onBusyChanged).not.toHaveBeenCalled();
  });

  it('swallows the cancellation error of a connect interrupted by destroy', async () => {
    let finish!: () => void;
    vi.mocked(FakeDBusProxy.new_for_bus).mockImplementation((...args: unknown[]) => {
      finish = () => (args[7] as any)(null, 'r');
    });
    vi.mocked(FakeDBusProxy.new_for_bus_finish).mockImplementation(() => {
      throw new Error('Operation was cancelled');
    });
    const client = new SyncClient(listener());
    const connecting = client.connect();
    client.destroy();
    finish();
    await expect(connecting).resolves.toBeUndefined();
  });
});
