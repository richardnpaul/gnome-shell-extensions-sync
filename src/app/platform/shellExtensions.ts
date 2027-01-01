/**
 * Client for GNOME Shell's own `org.gnome.Shell.Extensions` D-Bus API.
 *
 * Installing through `InstallRemoteExtension` lets the Shell download, verify
 * and install the extension after asking the user, so this app never handles
 * extension archives or writes into extension directories itself.
 */
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { EXTENSION_UUID } from '../../shared/dbus.js';
import { ValidationError, isValidUuid } from '../validation.js';

const SHELL_NAME = 'org.gnome.Shell.Extensions';
const SHELL_PATH = '/org/gnome/Shell/Extensions';
const PER_USER = 2;
const NO_TIMEOUT = GLib.MAXINT32;
const DEFAULT_TIMEOUT = -1;

export interface InstalledExtension {
  uuid: string;
  path: string;
}

type ExtensionInfo = { type?: unknown; path?: unknown };

const requireUuid = (uuid: string): GLib.Variant => {
  if (!isValidUuid(uuid)) throw new ValidationError('invalid extension uuid');
  return new GLib.Variant('(s)', [uuid]);
};

export class ShellExtensions {
  constructor(private readonly connection: Gio.DBusConnection = Gio.DBus.session) {}

  /** Per-user extensions other than this one. */
  async listUserExtensions(): Promise<InstalledExtension[]> {
    const reply = await this.call('ListExtensions', null, '(a{sa{sv}})');
    const [extensions] = reply.recursiveUnpack() as [Record<string, ExtensionInfo>];
    return Object.entries(extensions)
      .filter(([uuid, info]) => info.type === PER_USER && typeof info.path === 'string' && uuid !== EXTENSION_UUID)
      .map(([uuid, info]) => ({ uuid, path: info.path as string }));
  }

  async getExtensionPath(uuid: string): Promise<string | null> {
    const reply = await this.call('GetExtensionInfo', requireUuid(uuid), '(a{sv})');
    const [info] = reply.recursiveUnpack() as [ExtensionInfo];
    return typeof info.path === 'string' && info.path ? info.path : null;
  }

  /** Asks the Shell to install an extension from extensions.gnome.org. The user confirms it. */
  async install(uuid: string): Promise<boolean> {
    const reply = await this.call('InstallRemoteExtension', requireUuid(uuid), '(s)', NO_TIMEOUT);
    const [result] = reply.deepUnpack() as [string];
    return result === 'successful';
  }

  async uninstall(uuid: string): Promise<boolean> {
    const reply = await this.call('UninstallExtension', requireUuid(uuid), '(b)');
    const [success] = reply.deepUnpack() as [boolean];
    return success;
  }

  private call(method: string, parameters: GLib.Variant | null, replyType: string, timeout = DEFAULT_TIMEOUT) {
    return new Promise<GLib.Variant>((resolve, reject) => {
      this.connection.call(
        SHELL_NAME,
        SHELL_PATH,
        SHELL_NAME,
        method,
        parameters,
        new GLib.VariantType(replyType),
        Gio.DBusCallFlags.NO_AUTO_START,
        timeout,
        null,
        (connection, result) => {
          try {
            resolve((connection as Gio.DBusConnection).call_finish(result));
          } catch (error) {
            reject(error);
          }
        },
      );
    });
  }
}
