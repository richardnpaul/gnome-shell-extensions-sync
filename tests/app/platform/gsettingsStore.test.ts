import Gio from 'gi://Gio';
import { CUSTOM_KEYBINDINGS, GSettingsStore } from '../../../src/app/platform/gsettingsStore.js';
import { FakeSettings, FakeSettingsSchema, FakeSettingsSchemaSource, fakeDconf } from '../../mocks/gio.js';
import { FakeKeyFile, FakeVariant } from '../../mocks/glib.js';

const MEDIA_KEYS = '/org/gnome/settings-daemon/plugins/media-keys/';
const CUSTOM = `${MEDIA_KEYS}custom-keybindings/`;

const schemas = () => [
  new FakeSettingsSchema('org.gnome.desktop.interface', '/org/gnome/desktop/interface/', {
    'clock-format': { type: 's' },
    'text-scaling-factor': { type: 'd', inRange: (v) => (v.value as number) <= 3 },
  }),
  new FakeSettingsSchema('org.gnome.desktop.peripherals.mouse', '/org/gnome/desktop/peripherals/mouse/', {
    speed: { type: 'd' },
  }),
  new FakeSettingsSchema('org.gnome.desktop.peripherals.touchpad', '/org/gnome/desktop/peripherals/touchpad/', {
    'tap-to-click': { type: 'b' },
  }),
  new FakeSettingsSchema('org.gnome.desktop.peripheralsX', '/org/gnome/desktop/peripheralsX/', { x: { type: 's' } }),
  new FakeSettingsSchema('org.gnome.settings-daemon.plugins.media-keys', MEDIA_KEYS, {
    'custom-keybindings': { type: 'as' },
    'volume-up': { type: 'as' },
  }),
  new FakeSettingsSchema(CUSTOM_KEYBINDINGS.childSchemaId, null, {
    name: { type: 's' },
    command: { type: 's' },
    binding: { type: 's' },
  }),
];

const defaultSource = () => new FakeSettingsSchemaSource(schemas());
const store = (source = defaultSource()) => new GSettingsStore(source as any, true, [CUSTOM_KEYBINDINGS]);
const RELOCATABLE_WARNING = '[extensions-sync] [gsettings] skipping an invalid relocatable settings path';
const set = (path: string, key: string, type: string, value: unknown) =>
  fakeDconf.set(`${path}${key}`, new FakeVariant(type, value));

beforeEach(() => {
  fakeDconf.clear();
  FakeSettings.instances = [];
  FakeKeyFile.loadError = null;
});

describe('GSettingsStore', () => {
  it('describes the custom keybinding relocatable list', () => {
    expect(CUSTOM_KEYBINDINGS).toEqual({
      parentPath: '/org/gnome/settings-daemon/plugins/media-keys/',
      key: 'custom-keybindings',
      childSchemaId: 'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding',
      childPathPrefix: '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/',
    });
  });

  describe('factories', () => {
    it('forDefaultSource uses the default source recursively with custom keybindings', () => {
      // System schemas live in parent sources of the default source.
      const source = new FakeSettingsSchemaSource([], defaultSource());
      vi.mocked(Gio.SettingsSchemaSource.get_default).mockReturnValue(source);
      set(CUSTOM, 'custom0/name', 's', 'x');
      set(MEDIA_KEYS, 'custom-keybindings', 'as', [`${CUSTOM}custom0/`]);
      expect(GSettingsStore.forDefaultSource().dump(MEDIA_KEYS)).toContain('[custom-keybindings/custom0]');
    });

    it('forDefaultSource throws when there is no default source', () => {
      vi.mocked(Gio.SettingsSchemaSource.get_default).mockReturnValue(null);
      expect(() => GSettingsStore.forDefaultSource()).toThrow('no default GSettings schema source');
    });

    it('forDirectory builds a non-recursive source over the extension schemas', () => {
      const parent = defaultSource();
      const own = new FakeSettingsSchemaSource(
        [new FakeSettingsSchema('org.gnome.shell.extensions.a', '/org/gnome/shell/extensions/a/', {})],
        parent,
      );
      vi.mocked(Gio.SettingsSchemaSource.get_default).mockReturnValue(parent);
      vi.mocked(Gio.SettingsSchemaSource.new_from_directory).mockReturnValue(own);

      const result = GSettingsStore.forDirectory('/ext/schemas');

      expect(Gio.SettingsSchemaSource.new_from_directory).toHaveBeenCalledWith('/ext/schemas', parent, false);
      expect(result!.schemaPaths()).toEqual(['/org/gnome/shell/extensions/a/']);
    });

    it('forDirectory returns null when the directory has no compiled schemas', () => {
      vi.mocked(Gio.SettingsSchemaSource.new_from_directory).mockImplementation(() => {
        throw new Error('missing gschemas.compiled');
      });
      expect(GSettingsStore.forDirectory('/ext/schemas')).toBeNull();
    });
  });

  describe('schemaPaths', () => {
    it('lists the paths of non-relocatable schemas only', () => {
      expect(store().schemaPaths()).toEqual([
        '/org/gnome/desktop/interface/',
        '/org/gnome/desktop/peripherals/mouse/',
        '/org/gnome/desktop/peripherals/touchpad/',
        '/org/gnome/desktop/peripheralsX/',
        MEDIA_KEYS,
      ]);
    });
  });

  describe('dump', () => {
    it('writes user values only, in dconf dump group layout', () => {
      set('/org/gnome/desktop/peripherals/mouse/', 'speed', 'd', 0.5);
      set('/org/gnome/desktop/peripherals/touchpad/', 'tap-to-click', 'b', true);
      set('/org/gnome/desktop/peripheralsX/', 'x', 's', 'outside');
      set('/org/gnome/desktop/interface/', 'clock-format', 's', '24h');

      expect(store().dump('/org/gnome/desktop/peripherals/')).toBe(
        '[mouse]\nspeed=@d 0.5\n\n[touchpad]\ntap-to-click=@b true\n',
      );
    });

    it('uses the root group for the base schema itself', () => {
      set('/org/gnome/desktop/interface/', 'clock-format', 's', '24h');
      expect(store().dump('/org/gnome/desktop/interface/')).toBe('[/]\nclock-format=@s "24h"\n');
    });

    it('returns an empty dump when nothing is set', () => {
      expect(store().dump('/org/gnome/desktop/interface/')).toBe('');
    });

    it('includes valid custom keybinding children listed by the parent key', () => {
      set(MEDIA_KEYS, 'custom-keybindings', 'as', [
        `${CUSTOM}custom0/`,
        `${CUSTOM}custom1/`,
        `${CUSTOM}nested/deeper/`,
        '/elsewhere/custom2/',
        `${CUSTOM}bad name/`,
        CUSTOM,
      ]);
      set(`${CUSTOM}custom0/`, 'command', 's', 'gnome-terminal');
      set(`${CUSTOM}custom1/`, 'name', 's', 'Term');
      set(`${CUSTOM}nested/deeper/`, 'name', 's', 'skipped');
      set('/elsewhere/custom2/', 'name', 's', 'skipped');

      const text = store().dump(MEDIA_KEYS);

      expect(text).toContain('[custom-keybindings/custom0]\ncommand=@s "gnome-terminal"\n');
      expect(text).toContain('[custom-keybindings/custom1]\nname=@s "Term"\n');
      expect(text).not.toContain('skipped');
      expect(text).not.toContain('[custom-keybindings/nested');
      expect(vi.mocked(console.warn).mock.calls.filter(([m]) => m === RELOCATABLE_WARNING)).toHaveLength(4);
    });

    it('includes custom keybindings when dumping an ancestor of the parent path', () => {
      set(MEDIA_KEYS, 'custom-keybindings', 'as', [`${CUSTOM}custom0/`]);
      set(`${CUSTOM}custom0/`, 'name', 's', 'Term');
      expect(store().dump('/org/gnome/settings-daemon/plugins/')).toContain(
        '[media-keys/custom-keybindings/custom0]\nname=@s "Term"\n',
      );
    });

    it('reads the relocatable list only from the parent schema itself, not its descendants', () => {
      const extra = new FakeSettingsSchema('org.example.media-keys.extra', `${MEDIA_KEYS}extra/`, {
        'custom-keybindings': { type: 'as' },
      });
      set(`${MEDIA_KEYS}extra/`, 'custom-keybindings', 'as', [`${CUSTOM}custom5/`]);
      set(`${CUSTOM}custom5/`, 'name', 's', 'not listed by the parent');
      expect(store(new FakeSettingsSchemaSource([extra, ...schemas()])).dump(MEDIA_KEYS)).not.toContain(
        '[custom-keybindings/custom5]',
      );
    });

    it('does not warn when the current relocatable list is empty or missing', () => {
      store().dump(MEDIA_KEYS);
      store(new FakeSettingsSchemaSource(schemas().filter((s) => s.path !== MEDIA_KEYS))).dump(
        '/org/gnome/settings-daemon/',
      );
      expect(console.warn).not.toHaveBeenCalled();
    });

    it('does not dump custom keybindings for unrelated bases', () => {
      set(MEDIA_KEYS, 'custom-keybindings', 'as', [`${CUSTOM}custom0/`]);
      set(`${CUSTOM}custom0/`, 'name', 's', 'Term');
      expect(store().dump('/org/gnome/desktop/')).toBe('');
    });

    it('skips custom keybindings when their schema is not installed', () => {
      const source = new FakeSettingsSchemaSource(schemas().filter((s) => s.path !== null));
      set(MEDIA_KEYS, 'custom-keybindings', 'as', [`${CUSTOM}custom0/`]);
      set(`${CUSTOM}custom0/`, 'name', 's', 'Term');
      expect(store(source).dump(MEDIA_KEYS)).toBe(`[/]\ncustom-keybindings=@as ["${CUSTOM}custom0/"]\n`);
    });

    it('skips custom keybindings when the parent schema is not installed', () => {
      const source = new FakeSettingsSchemaSource(schemas().filter((s) => s.path !== MEDIA_KEYS));
      set(`${CUSTOM}custom0/`, 'name', 's', 'Term');
      expect(store(source).dump('/org/gnome/settings-daemon/')).toBe('');
    });

    it('ignores relocatable lists when none are configured', () => {
      set(MEDIA_KEYS, 'custom-keybindings', 'as', [`${CUSTOM}custom0/`]);
      set(`${CUSTOM}custom0/`, 'name', 's', 'Term');
      expect(new GSettingsStore(defaultSource() as any, true).dump(MEDIA_KEYS)).not.toContain('custom0]');
    });
  });

  describe('load', () => {
    it('writes typed, in-range values through delayed settings and syncs once', () => {
      store().load(
        '/org/gnome/desktop/',
        "[interface]\nclock-format='12h'\ntext-scaling-factor=1.25\n\n[peripherals/mouse]\nspeed=0.2\n",
      );

      expect(fakeDconf.get('/org/gnome/desktop/interface/clock-format')).toEqual(new FakeVariant('s', '12h'));
      expect(fakeDconf.get('/org/gnome/desktop/interface/text-scaling-factor')).toEqual(new FakeVariant('d', 1.25));
      expect(fakeDconf.get('/org/gnome/desktop/peripherals/mouse/speed')).toEqual(new FakeVariant('d', 0.2));
      expect(FakeSettings.instances.every((s) => s.delayed && s.applied === 1)).toBe(true);
      expect(Gio.Settings.sync).toHaveBeenCalledTimes(1);
    });

    it('parses values against the schema type', () => {
      store().load('/org/gnome/desktop/interface/', "[/]\nclock-format='24h'\n");
      expect(vi.mocked(FakeVariant.parse).mock.calls[0][0]!.str).toBe('s');
      expect(vi.mocked(FakeVariant.parse).mock.calls[0][1]).toBe("'24h'");
      expect(vi.mocked(FakeVariant.parse).mock.calls[0].slice(2)).toEqual([null, null]);
    });

    it('skips groups that resolve outside known schema paths (traversal and unknown paths)', () => {
      store().load(
        '/org/gnome/desktop/interface/',
        "[../../../../evil]\nx='1'\n\n[unknown]\nx='1'\n\n[/]\nclock-format='24h'\n",
      );
      expect([...fakeDconf.keys()]).toEqual(['/org/gnome/desktop/interface/clock-format']);
      expect(console.warn).toHaveBeenCalledWith('[extensions-sync] [gsettings] skipping a group with no known schema');
    });

    it('skips keys the schema does not declare', () => {
      store().load('/org/gnome/desktop/interface/', "[/]\nclock-format='24h'\nnot-a-key='x'\n");
      expect([...fakeDconf.keys()]).toEqual(['/org/gnome/desktop/interface/clock-format']);
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [gsettings] skipping a setting that its schema does not declare',
      );
    });

    it('skips values that do not parse as the schema type', () => {
      store().load('/org/gnome/desktop/interface/', '[/]\nclock-format=!garbage\ntext-scaling-factor=2\n');
      expect([...fakeDconf.keys()]).toEqual(['/org/gnome/desktop/interface/text-scaling-factor']);
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [gsettings] skipping a setting that does not parse as its schema type',
      );
    });

    it('skips values outside the schema range', () => {
      store().load('/org/gnome/desktop/interface/', '[/]\ntext-scaling-factor=99\n');
      expect(fakeDconf.size).toBe(0);
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [gsettings] skipping a setting outside its schema range',
      );
    });

    it('propagates keyfile syntax errors to the caller', () => {
      FakeKeyFile.loadError = new Error('GLib.KeyFileError: parse');
      expect(() => store().load('/org/gnome/desktop/interface/', 'garbage')).toThrow('GLib.KeyFileError: parse');
      expect(Gio.Settings.sync).not.toHaveBeenCalled();
    });

    it('writes custom keybinding children listed in the backup itself', () => {
      store().load(
        MEDIA_KEYS,
        `[/]\ncustom-keybindings=['${CUSTOM}custom0/']\n\n` +
          "[custom-keybindings/custom0]\nname='Term'\ncommand='gnome-terminal'\nbinding='<Super>t'\n\n" +
          "[custom-keybindings/custom9]\ncommand='not listed'\n",
      );
      expect(fakeDconf.get(`${CUSTOM}custom0/command`)).toEqual(new FakeVariant('s', 'gnome-terminal'));
      expect(fakeDconf.get(`${CUSTOM}custom0/binding`)).toEqual(new FakeVariant('s', '<Super>t'));
      expect(fakeDconf.has(`${CUSTOM}custom9/command`)).toBe(false);
      expect(fakeDconf.get(`${MEDIA_KEYS}custom-keybindings`)).toEqual(new FakeVariant('as', [`${CUSTOM}custom0/`]));
    });

    it('ignores custom keybinding children when the backup list is unparsable', () => {
      store().load(MEDIA_KEYS, "[/]\ncustom-keybindings=!bad\n\n[custom-keybindings/custom0]\nname='Term'\n");
      expect(fakeDconf.size).toBe(0);
      expect(console.warn).not.toHaveBeenCalledWith(RELOCATABLE_WARNING);
    });

    it('ignores custom keybinding children when the backup has no list', () => {
      store().load(MEDIA_KEYS, "[custom-keybindings/custom0]\nname='Term'\n");
      expect(fakeDconf.size).toBe(0);
      expect(console.warn).not.toHaveBeenCalledWith(RELOCATABLE_WARNING);
    });

    it('ignores listed children with invalid paths', () => {
      store().load(
        MEDIA_KEYS,
        `[/]\ncustom-keybindings=['${CUSTOM}../../../evil/', '${CUSTOM}a/b/']\n\n` +
          "[custom-keybindings/../../../evil]\nname='x'\n\n[custom-keybindings/a/b]\nname='x'\n",
      );
      expect([...fakeDconf.keys()]).toEqual([`${MEDIA_KEYS}custom-keybindings`]);
      expect(console.warn).toHaveBeenCalledWith(RELOCATABLE_WARNING);
    });

    it('ignores a list value that is not an array of strings', () => {
      store().load(
        MEDIA_KEYS,
        `[/]\ncustom-keybindings='${CUSTOM}custom0/'\n\n[custom-keybindings/custom0]\nname='x'\n`,
      );
      expect(fakeDconf.has(`${CUSTOM}custom0/name`)).toBe(false);
      expect(vi.mocked(FakeVariant.parse).mock.calls[0][0]!.str).toBe('as');
      expect(console.warn).not.toHaveBeenCalledWith(RELOCATABLE_WARNING);
    });

    it('does not consider custom keybindings for unrelated bases', () => {
      store().load('/org/gnome/desktop/', "[interface]\nclock-format='24h'\n");
      expect(FakeVariant.parse).toHaveBeenCalledTimes(1);
    });
  });
});
