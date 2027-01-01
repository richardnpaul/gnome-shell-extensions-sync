import { vi } from 'vitest';

/** Minimal GVariantType stand-in. */
export class FakeVariantType {
  constructor(public readonly str: string) {}
  dup_string(): string {
    return this.str;
  }
}

/**
 * Minimal GVariant stand-in. Text is parsed as JSON after converting GVariant
 * single quotes; text starting with `!` is treated as a syntax error.
 */
const VARIANT_TYPE_CHECKS: Record<string, (value: unknown) => boolean> = {
  s: (value) => typeof value === 'string',
  b: (value) => typeof value === 'boolean',
  d: (value) => typeof value === 'number',
  as: (value) => Array.isArray(value) && value.every((item) => typeof item === 'string'),
};

export class FakeVariant {
  constructor(
    public readonly type: string,
    public readonly value: unknown,
  ) {}

  static parse = vi.fn((type: FakeVariantType | null, text: string) => {
    if (text.startsWith('!')) {
      throw new Error('GLib.VariantParseError: invalid text');
    }
    let value: unknown = text;
    try {
      value = JSON.parse(text.replace(/'/g, '"'));
    } catch {
      // keep raw text
    }
    // Like GLib, refuse text that does not match a requested basic type.
    const conforms = type ? VARIANT_TYPE_CHECKS[type.str] : undefined;
    if (conforms && !conforms(value)) {
      throw new Error('GLib.VariantParseError: type mismatch');
    }
    return new FakeVariant(type ? type.str : '*', value);
  });

  static new_boolean = vi.fn((value: boolean) => new FakeVariant('b', value));

  print(annotate: boolean): string {
    return `${annotate ? `@${this.type} ` : ''}${JSON.stringify(this.value)}`;
  }

  get_type_string(): string {
    return this.type;
  }

  get_boolean(): boolean {
    return this.value as boolean;
  }

  deepUnpack(): unknown {
    return this.value;
  }

  deep_unpack(): unknown {
    return this.value;
  }

  recursiveUnpack(): unknown {
    return this.value;
  }

  lookup_value(key: string, type: FakeVariantType | null): FakeVariant | null {
    const entry = (this.value as Record<string, FakeVariant>)[key];
    if (!entry || (type && entry.type !== type.str)) return null;
    return entry;
  }
}

/** In-memory GKeyFile supporting the subset used by GSettingsStore. */
export class FakeKeyFile {
  groups = new Map<string, Map<string, string>>();

  static loadError: Error | null = null;

  load_from_data(data: string, _length: number, _flags: number): boolean {
    if (FakeKeyFile.loadError) throw FakeKeyFile.loadError;
    let current: Map<string, string> | undefined;
    for (const rawLine of data.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const header = /^\[(.*)\]$/.exec(line);
      if (header) {
        current = this.groups.get(header[1]) ?? new Map();
        this.groups.set(header[1], current);
        continue;
      }
      if (!current) throw new Error('GLib.KeyFileError: key outside group');
      const eq = line.indexOf('=');
      current.set(line.slice(0, eq), line.slice(eq + 1));
    }
    return true;
  }

  set_value(group: string, key: string, value: string): void {
    const entries = this.groups.get(group) ?? new Map();
    entries.set(key, value);
    this.groups.set(group, entries);
  }

  get_value(group: string, key: string): string {
    const value = this.groups.get(group)?.get(key);
    if (value === undefined) throw new Error('GLib.KeyFileError: not found');
    return value;
  }

  get_groups(): [string[], number] {
    const groups = [...this.groups.keys()];
    return [groups, groups.length];
  }

  get_keys(group: string): [string[], number] {
    const keys = [...(this.groups.get(group)?.keys() ?? [])];
    return [keys, keys.length];
  }

  to_data(): [string, number] {
    const text = [...this.groups.entries()]
      .map(([group, entries]) => `[${group}]\n${[...entries].map(([k, v]) => `${k}=${v}\n`).join('')}`)
      .join('\n');
    return [text, text.length];
  }
}

export class FakeGLibError extends Error {
  constructor(
    public readonly domain: number,
    public readonly code: number,
    message: string,
  ) {
    super(message);
  }
  matches(domain: number, code: number): boolean {
    return this.domain === domain && this.code === code;
  }
}

const GLib = {
  KeyFile: FakeKeyFile,
  KeyFileFlags: { NONE: 0 },
  Variant: FakeVariant,
  VariantType: Object.assign(FakeVariantType, { new: (str: string) => new FakeVariantType(str) }),
  Error: FakeGLibError,
  PRIORITY_DEFAULT: 0,
  MAXINT32: 2147483647,
  SOURCE_REMOVE: false,
  get_user_runtime_dir: vi.fn(() => '/run/user/1000'),
  get_user_config_dir: vi.fn(() => '/home/user/.config'),
  build_filenamev: vi.fn((parts: string[]) => parts.join('/')),
  find_program_in_path: vi.fn((name: string): string | null => `/usr/bin/${name}`),
  Bytes: class {
    constructor(public readonly data: Uint8Array) {}
    get_data(): Uint8Array {
      return this.data;
    }
    get_size(): number {
      return this.data.length;
    }
  },
};

export default GLib;
