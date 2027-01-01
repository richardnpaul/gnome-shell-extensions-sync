import { SyncService } from '../../src/app/syncService.js';
import { FakeExportedObject } from '../mocks/gio.js';
import { FakeVariant } from '../mocks/glib.js';

const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const invocation = () => ({ return_value: vi.fn(), return_dbus_error: vi.fn() });

const setup = () => {
  const save = deferred();
  const read = deferred();
  const engine = { save: vi.fn(() => save.promise), read: vi.fn(() => read.promise) };
  const app = { hold: vi.fn(), release: vi.fn(), quit: vi.fn() };
  const service = new SyncService(engine, app);
  const connection = { id: 'bus' };
  service.export(connection as any, '/org/gnome/Shell/Extensions/ExtensionsSync');
  const exported = vi.mocked(FakeExportedObject.wrapJSObject).mock.results[0].value as FakeExportedObject;
  return { save, read, engine, app, service, exported, connection };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('SyncService', () => {
  it('exports itself with the interface XML on the given connection and path', () => {
    const { service, exported, connection } = setup();
    expect(FakeExportedObject.wrapJSObject).toHaveBeenCalledWith(
      expect.stringContaining('<method name="Save" />'),
      service,
    );
    expect(exported.export).toHaveBeenCalledWith(connection, '/org/gnome/Shell/Extensions/ExtensionsSync');
  });

  it('is not busy initially', () => {
    expect(setup().service.Busy).toBe(false);
  });

  it('Save returns immediately, holds the app and reports busy', () => {
    const { service, app, exported, engine } = setup();
    const call = invocation();
    service.SaveAsync([], call as any);
    expect(call.return_value).toHaveBeenCalledWith(null);
    expect(engine.save).toHaveBeenCalled();
    expect(service.Busy).toBe(true);
    expect(app.hold).toHaveBeenCalledTimes(1);
    expect(exported.emit_property_changed).toHaveBeenCalledWith('Busy', new FakeVariant('b', true));
  });

  it('emits success, clears busy and releases the app when Save finishes', async () => {
    const { service, app, exported, save } = setup();
    service.SaveAsync([], invocation() as any);
    save.resolve();
    await flush();
    expect(exported.emit_signal).toHaveBeenCalledWith(
      'OperationFinished',
      new FakeVariant('(ss)', ['save', 'success']),
    );
    expect(exported.emit_property_changed).toHaveBeenLastCalledWith('Busy', new FakeVariant('b', false));
    expect(service.Busy).toBe(false);
    expect(app.release).toHaveBeenCalledTimes(1);
  });

  it('emits failure and logs the error when Read fails', async () => {
    const { service, exported, read, app, engine } = setup();
    service.ReadAsync([], invocation() as any);
    expect(engine.read).toHaveBeenCalled();
    read.reject(new Error('offline'));
    await flush();
    expect(exported.emit_signal).toHaveBeenCalledWith(
      'OperationFinished',
      new FakeVariant('(ss)', ['read', 'failure']),
    );
    expect(console.warn).toHaveBeenCalledWith('[extensions-sync] [service] read failed: Error: offline');
    expect(service.Busy).toBe(false);
    expect(app.release).toHaveBeenCalledTimes(1);
  });

  it('rejects a second operation while busy with the Busy D-Bus error', () => {
    const { service, engine, app } = setup();
    service.SaveAsync([], invocation() as any);
    const second = invocation();
    service.ReadAsync([], second as any);
    expect(second.return_dbus_error).toHaveBeenCalledWith(
      'org.gnome.Shell.Extensions.ExtensionsSync.Error.Busy',
      'Another sync operation is in progress',
    );
    expect(second.return_value).not.toHaveBeenCalled();
    expect(engine.read).not.toHaveBeenCalled();
    expect(app.hold).toHaveBeenCalledTimes(1);
  });

  it('accepts a new operation after the previous one finishes', async () => {
    const { service, engine, save } = setup();
    service.SaveAsync([], invocation() as any);
    save.resolve();
    await flush();
    const call = invocation();
    service.ReadAsync([], call as any);
    expect(call.return_value).toHaveBeenCalledWith(null);
    expect(engine.read).toHaveBeenCalled();
  });

  it('Quit returns immediately and quits the app at once when idle', () => {
    const { service, app } = setup();
    const call = invocation();
    service.QuitAsync([], call as any);
    expect(call.return_value).toHaveBeenCalledWith(null);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('Quit lets a running operation finish, then quits the app', async () => {
    const { service, app, exported, save } = setup();
    service.SaveAsync([], invocation() as any);
    service.QuitAsync([], invocation() as any);
    expect(app.quit).not.toHaveBeenCalled();
    save.resolve();
    await flush();
    expect(exported.emit_signal).toHaveBeenCalledWith('OperationFinished', expect.anything());
    expect(app.release).toHaveBeenCalledTimes(1);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('refuses new operations once a quit was requested', async () => {
    const { service, engine, save } = setup();
    service.SaveAsync([], invocation() as any);
    service.requestQuit();
    save.resolve();
    await flush();
    const call = invocation();
    service.ReadAsync([], call as any);
    expect(call.return_dbus_error).toHaveBeenCalledWith(
      'org.gnome.Shell.Extensions.ExtensionsSync.Error.Busy',
      'The sync app is shutting down',
    );
    expect(engine.read).not.toHaveBeenCalled();
  });

  it('does not quit after an operation when no quit was requested', async () => {
    const { service, app, save } = setup();
    service.SaveAsync([], invocation() as any);
    save.resolve();
    await flush();
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('unexports and stops emitting after unexport, but still finishes the operation', async () => {
    const { service, exported, save, app } = setup();
    service.SaveAsync([], invocation() as any);
    service.unexport();
    expect(exported.unexport).toHaveBeenCalled();
    exported.emit_signal.mockClear();
    exported.emit_property_changed.mockClear();
    save.resolve();
    await flush();
    expect(exported.emit_signal).not.toHaveBeenCalled();
    expect(exported.emit_property_changed).not.toHaveBeenCalled();
    expect(service.Busy).toBe(false);
    expect(app.release).toHaveBeenCalledTimes(1);
    service.unexport();
    expect(exported.unexport).toHaveBeenCalledTimes(1);
  });
});
