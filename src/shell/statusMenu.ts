import Gio from 'gi://Gio';
import St from 'gi://St';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export interface StatusMenuActions {
  upload(): void;
  download(): void;
  preferences(): void;
}

/** The panel button. It only renders state and forwards clicks. */
export class StatusMenu {
  private view?: { button: PanelMenu.Button; icon: St.Icon };
  private busy = false;
  private readonly settingsId: number;

  constructor(
    private readonly extensionPath: string,
    private readonly settings: Gio.Settings,
    private readonly actions: StatusMenuActions,
  ) {
    this.settingsId = settings.connect('changed::show-tray-icon', () => this.sync());
    this.sync();
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    this.update();
  }

  destroy(): void {
    this.settings.disconnect(this.settingsId);
    this.hide();
  }

  private sync(): void {
    if (this.settings.get_boolean('show-tray-icon')) {
      this.show();
    } else {
      this.hide();
    }
  }

  private show(): void {
    if (this.view) return;
    const button = new PanelMenu.Button(0.0, _('Sync Settings'), false);
    const icon = new St.Icon({ style_class: 'system-status-icon' });
    button.add_child(icon);
    const menu = button.menu as PopupMenu.PopupMenu;
    menu.addMenuItem(this.item(_('Upload'), 'upload', () => this.actions.upload()));
    menu.addMenuItem(this.item(_('Download'), 'download', () => this.actions.download()));
    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    menu.addMenuItem(this.item(_('Preferences'), 'preferences', () => this.actions.preferences()));
    Main.panel.addToStatusArea('extensions-sync', button);
    this.view = { button, icon };
    this.update();
  }

  private hide(): void {
    this.view?.button.destroy();
    this.view = undefined;
  }

  private update(): void {
    if (!this.view) return;
    const { button, icon } = this.view;
    button.reactive = !this.busy;
    icon.gicon = this.gicon(this.busy ? 'syncing' : 'synced');
    if (this.busy) (button.menu as PopupMenu.PopupMenu).close();
  }

  private item(label: string, iconName: string, onActivate: () => void): PopupMenu.PopupImageMenuItem {
    const item = new PopupMenu.PopupImageMenuItem(label, this.gicon(iconName));
    item.connect('activate', onActivate);
    return item;
  }

  private gicon(name: string): Gio.Icon {
    return Gio.icon_new_for_string(`${this.extensionPath}/icons/extensions-sync-${name}-symbolic.svg`);
  }
}
