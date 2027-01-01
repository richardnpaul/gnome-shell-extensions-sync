import GObject from 'gi://GObject';
import { SyncApplication } from '../../src/app/application.js';
import Gio from 'gi://Gio';
import { FakeApplication, fakeNameWatches, setFakeNameOwner } from '../mocks/gio.js';

describe('SyncApplication', () => {
  const setup = () => {
    const service = { export: vi.fn(), unexport: vi.fn(), requestQuit: vi.fn() };
    const createService = vi.fn(() => service);
    const app = new SyncApplication(createService) as unknown as FakeApplication & InstanceType<typeof SyncApplication>;
    return { app, service, createService };
  };

  it('is a GObject subclass of Gio.Application', () => {
    expect(GObject.registerClass).toBeTypeOf('function');
    expect(Object.getPrototypeOf(SyncApplication.prototype)).toBe(FakeApplication.prototype);
  });

  it('is a unique application with the extension D-Bus id and no inactivity timeout', () => {
    const { app } = setup();
    expect(app.props).toEqual({ application_id: 'org.gnome.Shell.Extensions.ExtensionsSync', flags: 0 });
    expect(app.inactivity_timeout).toBe(0);
  });

  it('holds itself at startup so it keeps running until asked to quit, and chains up', () => {
    const { app } = setup();
    const parent = vi.spyOn(FakeApplication.prototype, 'vfunc_startup');
    app.vfunc_startup();
    expect(parent).toHaveBeenCalledTimes(1);
    expect(app.hold).toHaveBeenCalledTimes(1);
    expect(app.release).not.toHaveBeenCalled();
  });

  it('watches the org.gnome.Shell name from startup until shutdown, and chains up', () => {
    const { app } = setup();
    const parent = vi.spyOn(FakeApplication.prototype, 'vfunc_shutdown');
    app.vfunc_startup();
    expect(Gio.bus_watch_name).toHaveBeenCalledWith(
      Gio.BusType.SESSION,
      'org.gnome.Shell',
      Gio.BusNameWatcherFlags.NONE,
      expect.any(Function),
      expect.any(Function),
    );
    app.vfunc_shutdown();
    expect(fakeNameWatches.size).toBe(0);
    expect(parent).toHaveBeenCalledTimes(1);
  });

  it('shuts down without a watch when startup never ran', () => {
    const { app } = setup();
    expect(() => app.vfunc_shutdown()).not.toThrow();
    expect(Gio.bus_unwatch_name).not.toHaveBeenCalled();
  });

  it('does not quit while GNOME Shell has never been seen (e.g. in tests)', () => {
    const { app, service } = setup();
    app.vfunc_dbus_register({} as any, '/x');
    app.vfunc_startup();
    setFakeNameOwner('org.gnome.Shell', null);
    expect(service.requestQuit).not.toHaveBeenCalled();
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('asks the service to quit when GNOME Shell goes away, so it is never orphaned', () => {
    const { app, service } = setup();
    app.vfunc_dbus_register({} as any, '/x');
    app.vfunc_startup();
    setFakeNameOwner('org.gnome.Shell', ':1.2');
    expect(service.requestQuit).not.toHaveBeenCalled();
    setFakeNameOwner('org.gnome.Shell', null);
    expect(service.requestQuit).toHaveBeenCalledTimes(1);
    expect(app.quit).not.toHaveBeenCalled();
  });

  it('quits directly when GNOME Shell goes away and no service is exported', () => {
    const { app } = setup();
    app.vfunc_startup();
    setFakeNameOwner('org.gnome.Shell', ':1.2');
    setFakeNameOwner('org.gnome.Shell', null);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('exports the service during D-Bus registration, before the name is owned, and chains up', () => {
    const { app, service, createService } = setup();
    const parent = vi.spyOn(FakeApplication.prototype, 'vfunc_dbus_register').mockReturnValue(false);
    const connection = { bus: true };
    expect(createService).not.toHaveBeenCalled();
    expect(app.vfunc_dbus_register(connection as any, '/app/path')).toBe(false);
    expect(createService).toHaveBeenCalledWith(app);
    expect(service.export).toHaveBeenCalledWith(connection, '/org/gnome/Shell/Extensions/ExtensionsSync');
    expect(parent).toHaveBeenCalledWith(connection, '/app/path');
  });

  it('unexports the service when unregistering and chains up', () => {
    const { app, service } = setup();
    const parent = vi.spyOn(FakeApplication.prototype, 'vfunc_dbus_unregister');
    app.vfunc_dbus_register({} as any, '/x');
    app.vfunc_dbus_unregister({ c: 1 } as any, '/x');
    expect(service.unexport).toHaveBeenCalledTimes(1);
    expect(parent).toHaveBeenCalledWith({ c: 1 }, '/x');
    app.vfunc_dbus_unregister({} as any, '/x');
    expect(service.unexport).toHaveBeenCalledTimes(1);
  });

  it('does nothing when activated (including by a second instance)', () => {
    const { app, createService } = setup();
    expect(() => app.vfunc_activate()).not.toThrow();
    expect(createService).not.toHaveBeenCalled();
  });
});
