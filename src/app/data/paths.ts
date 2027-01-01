/** dconf directories synced by the keybindings data provider. */
export const KEYBINDING_PATHS: ReadonlyArray<string> = [
  '/org/gnome/mutter/keybindings/',
  '/org/gnome/mutter/wayland/keybindings/',
  '/org/gnome/shell/keybindings/',
  '/org/gnome/desktop/wm/keybindings/',
  '/org/gnome/settings-daemon/plugins/media-keys/',
];

/** dconf directories synced by the tweaks data provider. */
export const TWEAK_PATHS: ReadonlyArray<string> = [
  '/org/gnome/desktop/background/',
  '/org/gnome/desktop/calendar/',
  '/org/gnome/desktop/input-sources/',
  '/org/gnome/desktop/interface/',
  '/org/gnome/desktop/peripherals/',
  '/org/gnome/desktop/screensaver/',
  '/org/gnome/desktop/sound/',
  '/org/gnome/desktop/wm/preferences/',
  '/org/gnome/mutter/',
  '/org/gnome/settings-daemon/plugins/xsettings/',
];
