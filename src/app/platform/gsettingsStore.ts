/**
 * Reads and writes settings through GSettings schemas, producing and accepting
 * the same keyfile text as `dconf dump` / `dconf load` without spawning them.
 *
 * Writes are restricted to keys declared by a known schema at a known path,
 * and every value must parse as the key's type and pass its range check, so a
 * hostile backup cannot write arbitrary dconf keys.
 */
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { logger } from '../../shared/utils.js';

const log = logger('gsettings');

/** A relocatable schema whose instance paths are listed by a key of a parent schema. */
export interface RelocatableList {
  parentPath: string;
  key: string;
  childSchemaId: string;
  childPathPrefix: string;
}

export const CUSTOM_KEYBINDINGS: RelocatableList = {
  parentPath: '/org/gnome/settings-daemon/plugins/media-keys/',
  key: 'custom-keybindings',
  childSchemaId: 'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding',
  childPathPrefix: '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/',
};

const CHILD_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+\/$/;

interface Target {
  schema: Gio.SettingsSchema;
  path: string;
}

const groupFor = (base: string, path: string): string => (path === base ? '/' : path.slice(base.length, -1));

const pathFor = (base: string, group: string): string => (group === '/' ? base : `${base}${group}/`);

export class GSettingsStore {
  constructor(
    private readonly source: Gio.SettingsSchemaSource,
    private readonly recursive: boolean,
    private readonly relocatable: ReadonlyArray<RelocatableList> = [],
  ) {}

  /** Store over the system and user schemas, including custom media-key keybindings. */
  static forDefaultSource(): GSettingsStore {
    const source = Gio.SettingsSchemaSource.get_default();
    if (!source) throw new Error('no default GSettings schema source');
    return new GSettingsStore(source, true, [CUSTOM_KEYBINDINGS]);
  }

  /** Store over only the schemas compiled in `directory`, or null if there are none. */
  static forDirectory(directory: string): GSettingsStore | null {
    try {
      const source = Gio.SettingsSchemaSource.new_from_directory(
        directory,
        Gio.SettingsSchemaSource.get_default(),
        false,
      );
      return new GSettingsStore(source, false);
    } catch {
      return null;
    }
  }

  /** Paths of the non-relocatable schemas in this store's source. */
  schemaPaths(): string[] {
    return this.allFixedTargets().map((target) => target.path);
  }

  /** Dumps the user values of every known schema under `base`. */
  dump(base: string): string {
    const targets = [...this.fixedTargets(base), ...this.relocatableTargets(base, (list) => this.currentList(list))];
    const keyfile = new GLib.KeyFile();
    for (const target of targets) {
      const settings = this.settingsFor(target);
      const group = groupFor(base, target.path);
      for (const key of target.schema.list_keys()) {
        const value = settings.get_user_value(key);
        if (value) keyfile.set_value(group, key, value.print(true));
      }
    }
    return keyfile.to_data()[0];
  }

  /** Loads `text` (dconf keyfile format) under `base`. Throws if the text is not a keyfile. */
  load(base: string, text: string): void {
    const keyfile = new GLib.KeyFile();
    keyfile.load_from_data(text, text.length, GLib.KeyFileFlags.NONE);

    const targets = new Map<string, Target>();
    for (const target of this.fixedTargets(base)) targets.set(target.path, target);
    for (const target of this.relocatableTargets(base, (list) => this.backupList(list, base, keyfile))) {
      targets.set(target.path, target);
    }

    for (const group of keyfile.get_groups()[0]) {
      const target = targets.get(pathFor(base, group));
      if (target) {
        this.write(target, keyfile, group);
      } else {
        log.warn('skipping a group with no known schema');
      }
    }
    Gio.Settings.sync();
  }

  private allFixedTargets(): Target[] {
    return this.source.list_schemas(this.recursive)[0].map((id) => {
      const schema = this.source.lookup(id, this.recursive) as Gio.SettingsSchema;
      return { schema, path: schema.get_path() as string };
    });
  }

  private fixedTargets(base: string): Target[] {
    return this.allFixedTargets().filter((target) => target.path.startsWith(base));
  }

  private relocatableTargets(base: string, readChildren: (list: RelocatableList) => string[]): Target[] {
    const targets: Target[] = [];
    for (const list of this.relocatable) {
      const schema = this.source.lookup(list.childSchemaId, true);
      if (!list.parentPath.startsWith(base) || !schema) continue;
      for (const path of readChildren(list)) {
        if (
          path.startsWith(list.childPathPrefix) &&
          CHILD_SEGMENT_PATTERN.test(path.slice(list.childPathPrefix.length))
        ) {
          targets.push({ schema, path });
        } else {
          log.warn('skipping an invalid relocatable settings path');
        }
      }
    }
    return targets;
  }

  private currentList(list: RelocatableList): string[] {
    return this.fixedTargets(list.parentPath)
      .filter((target) => target.path === list.parentPath)
      .flatMap((parent) => this.settingsFor(parent).get_strv(list.key));
  }

  private backupList(list: RelocatableList, base: string, keyfile: GLib.KeyFile): string[] {
    try {
      const text = keyfile.get_value(groupFor(base, list.parentPath), list.key);
      // Parsing as `as` guarantees an array of strings.
      return GLib.Variant.parse(new GLib.VariantType('as'), text, null, null).deepUnpack() as string[];
    } catch {
      return [];
    }
  }

  private write(target: Target, keyfile: GLib.KeyFile, group: string): void {
    const settings = this.settingsFor(target);
    settings.delay();
    for (const key of keyfile.get_keys(group)[0]) {
      const value = this.parseValue(target.schema, key, keyfile.get_value(group, key));
      if (value) settings.set_value(key, value);
    }
    settings.apply();
  }

  /** Parses `text` as the schema type of `key`, or logs why it is skipped and returns null. */
  private parseValue(schema: Gio.SettingsSchema, key: string, text: string): GLib.Variant | null {
    // get_key() aborts the process for an unknown key, so check first.
    if (!schema.has_key(key)) {
      log.warn('skipping a setting that its schema does not declare');
      return null;
    }
    const schemaKey = schema.get_key(key);
    let value: GLib.Variant;
    try {
      value = GLib.Variant.parse(schemaKey.get_value_type(), text, null, null);
    } catch {
      log.warn('skipping a setting that does not parse as its schema type');
      return null;
    }
    if (schemaKey.range_check(value)) return value;
    log.warn('skipping a setting outside its schema range');
    return null;
  }

  private settingsFor(target: Target): Gio.Settings {
    return new Gio.Settings({ settings_schema: target.schema, path: target.path });
  }
}
