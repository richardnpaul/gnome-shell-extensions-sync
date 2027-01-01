import { KEYBINDING_PATHS, TWEAK_PATHS } from '../../../src/app/data/paths.js';

// These lists are the allow-list for settings restored from an untrusted backup
// (security finding S3). Any change must be deliberate, so pin them exactly.
describe('synced settings paths', () => {
  it('allow-lists exactly the keybinding directories', () => {
    expect(KEYBINDING_PATHS).toEqual([
      '/org/gnome/mutter/keybindings/',
      '/org/gnome/mutter/wayland/keybindings/',
      '/org/gnome/shell/keybindings/',
      '/org/gnome/desktop/wm/keybindings/',
      '/org/gnome/settings-daemon/plugins/media-keys/',
    ]);
  });

  it('allow-lists exactly the tweak directories', () => {
    expect(TWEAK_PATHS).toEqual([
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
    ]);
  });
});
