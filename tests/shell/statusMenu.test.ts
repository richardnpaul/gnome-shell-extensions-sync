import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Button } from 'resource:///org/gnome/shell/ui/panelMenu.js';
import { PopupImageMenuItem, PopupSeparatorMenuItem } from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { StatusMenu } from '../../src/shell/statusMenu.js';
import { FakeSettings } from '../mocks/gio.js';

const EXT = '/ext';

const setup = (showTrayIcon = true) => {
  const settings = new FakeSettings();
  settings.values = { 'show-tray-icon': showTrayIcon };
  const actions = { upload: vi.fn(), download: vi.fn(), preferences: vi.fn() };
  (Button as any).instances = [];
  const menu = new StatusMenu(EXT, settings as any, actions);
  const button = () => (Button as any).instances.at(-1) as any;
  return { settings, actions, menu, button };
};

describe('StatusMenu', () => {
  it('adds the panel button with the synced icon and three actions', () => {
    const { button } = setup();
    const b = button();
    expect([b.align, b.name, b.dontCreateMenu]).toEqual([0, 'T(Sync Settings)', false]);
    expect(Main.panel.addToStatusArea).toHaveBeenCalledWith('extensions-sync', b);
    expect(b.children[0].gicon).toEqual({ path: `${EXT}/icons/extensions-sync-synced-symbolic.svg` });
    expect(b.children[0].style_class).toBe('system-status-icon');
    const [upload, download, separator, prefs] = b.menu.items;
    expect([upload.label, upload.icon]).toEqual([
      'T(Upload)',
      { path: `${EXT}/icons/extensions-sync-upload-symbolic.svg` },
    ]);
    expect([download.label, download.icon]).toEqual([
      'T(Download)',
      { path: `${EXT}/icons/extensions-sync-download-symbolic.svg` },
    ]);
    expect(separator).toBeInstanceOf(PopupSeparatorMenuItem);
    expect([prefs.label, prefs.icon]).toEqual([
      'T(Preferences)',
      { path: `${EXT}/icons/extensions-sync-preferences-symbolic.svg` },
    ]);
  });

  it('runs the matching action when an item is activated', () => {
    const { button, actions } = setup();
    const [upload, download, , prefs] = button().menu.items as PopupImageMenuItem[];
    upload.activate();
    expect(actions.upload).toHaveBeenCalledTimes(1);
    download.activate();
    expect(actions.download).toHaveBeenCalledTimes(1);
    prefs.activate();
    expect(actions.preferences).toHaveBeenCalledTimes(1);
  });

  it('shows the syncing icon and disables the button while busy', () => {
    const { button, menu } = setup();
    menu.setBusy(true);
    const b = button();
    expect(b.reactive).toBe(false);
    expect(b.children[0].gicon).toEqual({ path: `${EXT}/icons/extensions-sync-syncing-symbolic.svg` });
    expect(b.menu.close).toHaveBeenCalled();
    menu.setBusy(false);
    expect(b.reactive).toBe(true);
    expect(b.children[0].gicon).toEqual({ path: `${EXT}/icons/extensions-sync-synced-symbolic.svg` });
    expect(b.menu.close).toHaveBeenCalledTimes(1);
  });

  it('does not create a button when the tray icon is hidden, but remembers the busy state', () => {
    const { button, menu, settings } = setup(false);
    expect(button()).toBeUndefined();
    menu.setBusy(true);
    settings.values['show-tray-icon'] = true;
    settings.emit('changed::show-tray-icon');
    expect(button().reactive).toBe(false);
  });

  it('follows the show-tray-icon setting', () => {
    const { button, settings } = setup();
    const first = button();
    settings.values['show-tray-icon'] = false;
    settings.emit('changed::show-tray-icon');
    expect(first.destroy).toHaveBeenCalled();
    settings.values['show-tray-icon'] = true;
    settings.emit('changed::show-tray-icon');
    expect(button()).not.toBe(first);
    settings.emit('changed::show-tray-icon');
    expect((Button as any).instances).toHaveLength(2);
  });

  it('destroy removes the button and disconnects the settings signal', () => {
    const { button, menu, settings } = setup();
    menu.destroy();
    expect(button().destroy).toHaveBeenCalled();
    expect(settings.handlerCount()).toBe(0);
    menu.setBusy(true);
    expect(button().reactive).toBe(true);
  });
});
