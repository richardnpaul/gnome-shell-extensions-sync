import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { ShellExtensions } from '../../../src/app/platform/shellExtensions.js';
import { FakeDBusConnection } from '../../mocks/gio.js';
import { FakeVariant } from '../../mocks/glib.js';

const reply = (value: unknown) => new FakeVariant('reply', value);

const setup = (result: unknown | Error) => {
  const connection = new FakeDBusConnection();
  connection.call.mockImplementation((...args: unknown[]) => {
    const callback = args[9] as (conn: unknown, res: unknown) => void;
    callback(connection, 'async-result');
  });
  connection.call_finish.mockImplementation(() => {
    if (result instanceof Error) throw result;
    return reply(result);
  });
  return { connection, shell: new ShellExtensions(connection as any) };
};

const callArgs = (connection: FakeDBusConnection) => connection.call.mock.calls[0];

describe('ShellExtensions', () => {
  it('defaults to the session bus', async () => {
    const { connection } = setup([{}]);
    const Gio = (await import('gi://Gio')).default as any;
    Gio.DBus.session.call.mockImplementation((...args: unknown[]) => (args[9] as any)(Gio.DBus.session, 'r'));
    Gio.DBus.session.call_finish.mockReturnValue(reply([{}]));
    await expect(new ShellExtensions().listUserExtensions()).resolves.toEqual([]);
    expect(connection.call).not.toHaveBeenCalled();
  });

  it('lists per-user extensions with a path, excluding this extension', async () => {
    const { connection, shell } = setup([
      {
        'user@example.com': { type: 2, path: '/home/u/.local/share/gnome-shell/extensions/user@example.com' },
        'system@example.com': { type: 1, path: '/usr/share/gnome-shell/extensions/system@example.com' },
        'extensions-sync@richardnpaul.github.com': { type: 2, path: '/self' },
        'nopath@example.com': { type: 2 },
      },
    ]);

    await expect(shell.listUserExtensions()).resolves.toEqual([
      { uuid: 'user@example.com', path: '/home/u/.local/share/gnome-shell/extensions/user@example.com' },
    ]);

    const [name, path, iface, method, params, replyType, flags, timeout, cancellable] = callArgs(connection);
    expect([name, path, iface, method, params]).toEqual([
      'org.gnome.Shell.Extensions',
      '/org/gnome/Shell/Extensions',
      'org.gnome.Shell.Extensions',
      'ListExtensions',
      null,
    ]);
    expect((replyType as any).str).toBe('(a{sa{sv}})');
    // NO_AUTO_START: without a running Shell, the bus would otherwise start the
    // GTK Extensions app, which owns the same name.
    expect([flags, timeout, cancellable]).toEqual([Gio.DBusCallFlags.NO_AUTO_START, -1, null]);
  });

  it('returns the installed path of an extension', async () => {
    const { connection, shell } = setup([{ path: '/ext/a@b', type: 2 }]);
    await expect(shell.getExtensionPath('a@b')).resolves.toBe('/ext/a@b');
    const args = callArgs(connection);
    expect(args[3]).toBe('GetExtensionInfo');
    expect(args[4]).toEqual(new GLib.Variant('(s)', ['a@b']));
    expect((args[5] as any).str).toBe('(a{sv})');
  });

  it.each([[{}], [{ path: '' }], [{ path: 5 }]])('returns null when the extension has no path (%j)', async (info) => {
    const { shell } = setup([info]);
    await expect(shell.getExtensionPath('a@b')).resolves.toBeNull();
  });

  it('installs through InstallRemoteExtension without a call timeout', async () => {
    const { connection, shell } = setup(['successful']);
    await expect(shell.install('a@b')).resolves.toBe(true);
    const args = callArgs(connection);
    expect(args[3]).toBe('InstallRemoteExtension');
    expect(args[4]).toEqual(new GLib.Variant('(s)', ['a@b']));
    expect((args[5] as any).str).toBe('(s)');
    expect(args[7]).toBe(2147483647);
  });

  it('reports a cancelled install as not installed', async () => {
    const { shell } = setup(['cancelled']);
    await expect(shell.install('a@b')).resolves.toBe(false);
  });

  it('uninstalls through UninstallExtension', async () => {
    const { connection, shell } = setup([true]);
    await expect(shell.uninstall('a@b')).resolves.toBe(true);
    const args = callArgs(connection);
    expect(args[3]).toBe('UninstallExtension');
    expect(args[4]).toEqual(new GLib.Variant('(s)', ['a@b']));
    expect((args[5] as any).str).toBe('(b)');
    expect(args[7]).toBe(-1);
  });

  it('reports a failed uninstall', async () => {
    const { shell } = setup([false]);
    await expect(shell.uninstall('a@b')).resolves.toBe(false);
  });

  it('propagates D-Bus errors', async () => {
    const { shell } = setup(new Error('GDBus.Error: no such extension'));
    await expect(shell.uninstall('a@b')).rejects.toThrow('GDBus.Error: no such extension');
  });

  it.each(['../../evil@x', 'not-a-uuid', 'a@b; rm -rf ~'])(
    'refuses invalid uuid %j before calling D-Bus',
    async (uuid) => {
      const { connection, shell } = setup([true]);
      await expect(shell.install(uuid)).rejects.toThrow('invalid extension uuid');
      await expect(shell.uninstall(uuid)).rejects.toThrow('invalid extension uuid');
      await expect(shell.getExtensionPath(uuid)).rejects.toThrow('invalid extension uuid');
      expect(connection.call).not.toHaveBeenCalled();
    },
  );
});
