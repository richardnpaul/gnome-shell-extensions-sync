import { vi } from 'vitest';
import { FakeVariant, FakeVariantType } from './glib.js';

/* ------------------------------------------------------------------ */
/* GSettings fakes backed by an in-memory dconf database.              */
/* ------------------------------------------------------------------ */

/** path + key → user value. Seed and inspect it from tests. */
export const fakeDconf = new Map<string, FakeVariant>();

export interface FakeKeySpec {
  type: string;
  inRange?: (value: FakeVariant) => boolean;
}

export class FakeSettingsSchema {
  constructor(
    public readonly id: string,
    public readonly path: string | null,
    public readonly keys: Record<string, FakeKeySpec>,
  ) {}

  get_id(): string {
    return this.id;
  }

  get_path(): string | null {
    return this.path;
  }

  list_keys(): string[] {
    return Object.keys(this.keys);
  }

  has_key(key: string): boolean {
    return Object.hasOwn(this.keys, key);
  }

  get_key(key: string) {
    const spec = this.keys[key];
    return {
      get_value_type: () => new FakeVariantType(spec.type),
      range_check: (value: FakeVariant) => (spec.inRange ? spec.inRange(value) : true),
    };
  }
}

export class FakeSettingsSchemaSource {
  constructor(
    public readonly schemas: FakeSettingsSchema[],
    public readonly parent: FakeSettingsSchemaSource | null = null,
  ) {}

  static get_default = vi.fn((): FakeSettingsSchemaSource | null => null);
  static new_from_directory = vi.fn();

  private all(recursive: boolean): FakeSettingsSchema[] {
    return recursive && this.parent ? [...this.schemas, ...this.parent.all(true)] : this.schemas;
  }

  list_schemas(recursive: boolean): [string[], string[]] {
    const schemas = this.all(recursive);
    return [
      schemas.filter((s) => s.path !== null).map((s) => s.id),
      schemas.filter((s) => s.path === null).map((s) => s.id),
    ];
  }

  lookup(id: string, recursive: boolean): FakeSettingsSchema | null {
    return this.all(recursive).find((s) => s.id === id) ?? null;
  }
}

export class FakeSettings {
  static instances: FakeSettings[] = [];
  static sync = vi.fn();

  readonly schema: FakeSettingsSchema;
  readonly path: string;
  delayed = false;
  pending = new Map<string, FakeVariant>();
  applied = 0;
  private handlers = new Map<number, { signal: string; callback: (...args: unknown[]) => void }>();
  private nextId = 1;
  values: Record<string, unknown> = {};

  constructor(props: { settings_schema?: FakeSettingsSchema; path?: string; schema_id?: string } = {}) {
    this.schema = props.settings_schema ?? new FakeSettingsSchema(props.schema_id ?? 'test', '/test/', {});
    this.path = props.path ?? (this.schema.path as string);
    FakeSettings.instances.push(this);
  }

  get_user_value(key: string): FakeVariant | null {
    return fakeDconf.get(`${this.path}${key}`) ?? null;
  }

  get_strv(key: string): string[] {
    return (fakeDconf.get(`${this.path}${key}`)?.value as string[]) ?? [];
  }

  set_value(key: string, value: FakeVariant): boolean {
    if (this.delayed) {
      this.pending.set(key, value);
    } else {
      fakeDconf.set(`${this.path}${key}`, value);
    }
    return true;
  }

  delay(): void {
    this.delayed = true;
  }

  apply(): void {
    for (const [key, value] of this.pending) fakeDconf.set(`${this.path}${key}`, value);
    this.pending.clear();
    this.applied++;
  }

  // Simple typed accessors used by the app/extension settings object.
  get_enum = vi.fn((key: string) => (this.values[key] as number) ?? 0);
  get_flags = vi.fn((key: string) => (this.values[key] as number) ?? 0);
  get_string = vi.fn((key: string) => (this.values[key] as string) ?? '');
  get_boolean = vi.fn((key: string) => (this.values[key] as boolean) ?? false);
  set_enum = vi.fn((key: string, value: number) => {
    this.values[key] = value;
    return true;
  });
  set_flags = vi.fn((key: string, value: number) => {
    this.values[key] = value;
    return true;
  });
  set_string = vi.fn((key: string, value: string) => {
    this.values[key] = value;
    return true;
  });
  reset = vi.fn();
  bind = vi.fn();

  connect = vi.fn((signal: string, callback: (...args: unknown[]) => void) => {
    const id = this.nextId++;
    this.handlers.set(id, { signal, callback });
    return id;
  });

  disconnect = vi.fn((id: number) => {
    this.handlers.delete(id);
  });

  emit(signal: string, ...args: unknown[]): void {
    for (const handler of [...this.handlers.values()]) {
      if (handler.signal === signal) handler.callback(this, ...args);
    }
  }

  handlerCount(): number {
    return this.handlers.size;
  }
}

/* ------------------------------------------------------------------ */
/* Files.                                                              */
/* ------------------------------------------------------------------ */

export class FakeFile {
  static files = new Map<string, Uint8Array>();
  static dirs = new Set<string>();
  static failures: Partial<Record<'load' | 'replace' | 'delete' | 'mkdir' | 'info', Error>> = {};

  constructor(public readonly path: string | null) {}

  static new_for_path = vi.fn((path: string) => new FakeFile(path));
  static new_for_uri = vi.fn((uri: string) => new FakeFile(uri.startsWith('file://') ? decodeURI(uri.slice(7)) : null));

  get_path(): string | null {
    return this.path;
  }

  get_uri(): string {
    return `file://${this.path}`;
  }

  get_parent(): FakeFile | null {
    if (!this.path || this.path === '/') return null;
    return new FakeFile(this.path.slice(0, this.path.lastIndexOf('/')) || '/');
  }

  get_child(name: string): FakeFile {
    return new FakeFile(`${this.path}/${name}`);
  }

  query_exists(): boolean {
    return FakeFile.files.has(this.path as string) || FakeFile.dirs.has(this.path as string);
  }

  query_info_async(_attrs: string, _flags: number, _prio: number, _c: unknown, cb: (s: FakeFile, r: unknown) => void) {
    cb(this, 'info');
  }

  query_info_finish(_res: unknown) {
    if (FakeFile.failures.info) throw FakeFile.failures.info;
    const data = FakeFile.files.get(this.path as string);
    if (!data) throw new FakeGioError(IOErrorEnum.NOT_FOUND, 'No such file');
    return { get_size: () => data.length };
  }

  load_contents_async(_c: unknown, cb: (s: FakeFile, r: unknown) => void): void {
    cb(this, 'load');
  }

  load_contents_finish(_res: unknown): [boolean, Uint8Array, string] {
    if (FakeFile.failures.load) throw FakeFile.failures.load;
    const data = FakeFile.files.get(this.path as string);
    if (!data) throw new FakeGioError(IOErrorEnum.NOT_FOUND, 'No such file');
    return [true, data, 'etag'];
  }

  replace_contents_bytes_async(
    contents: { get_data(): Uint8Array },
    _etag: unknown,
    _backup: boolean,
    _flags: number,
    _c: unknown,
    cb: (s: FakeFile, r: unknown) => void,
  ): void {
    this.lastReplace = contents.get_data();
    this.lastReplaceFlags = _flags;
    this.lastReplaceBackup = _backup;
    cb(this, 'replace');
  }

  lastReplace?: Uint8Array;
  lastReplaceFlags?: number;
  lastReplaceBackup?: boolean;

  replace_contents_finish(_res: unknown): [boolean, string] {
    if (FakeFile.failures.replace) throw FakeFile.failures.replace;
    FakeFile.files.set(this.path as string, this.lastReplace as Uint8Array);
    return [true, 'etag'];
  }

  delete_async(_prio: number, _c: unknown, cb: (s: FakeFile, r: unknown) => void): void {
    cb(this, 'delete');
  }

  delete_finish(_res: unknown): boolean {
    if (FakeFile.failures.delete) throw FakeFile.failures.delete;
    if (!FakeFile.files.delete(this.path as string)) throw new FakeGioError(IOErrorEnum.NOT_FOUND, 'No such file');
    return true;
  }

  make_directory_async(_prio: number, _c: unknown, cb: (s: FakeFile, r: unknown) => void): void {
    cb(this, 'mkdir');
  }

  make_directory_finish(_res: unknown): boolean {
    return this.make_directory_with_parents(null);
  }

  make_directory_with_parents(_c: unknown): boolean {
    if (FakeFile.failures.mkdir) throw FakeFile.failures.mkdir;
    if (FakeFile.dirs.has(this.path as string)) throw new FakeGioError(IOErrorEnum.EXISTS, 'exists');
    FakeFile.dirs.add(this.path as string);
    return true;
  }
}

export const IOErrorEnum = { NOT_FOUND: 1, EXISTS: 2, PERMISSION_DENIED: 14, CANCELLED: 19 };

export class FakeGioError extends Error {
  constructor(
    public readonly code: number,
    message: string,
  ) {
    super(message);
  }
  matches(domain: unknown, code: number): boolean {
    return domain === IOErrorEnum && code === this.code;
  }
}

/* ------------------------------------------------------------------ */
/* D-Bus.                                                              */
/* ------------------------------------------------------------------ */

export class FakeDBusConnection {
  call = vi.fn();
  call_finish = vi.fn();
}

export const fakeSessionBus = new FakeDBusConnection();

export class FakeExportedObject {
  static wrapJSObject = vi.fn((_xml: string, impl: unknown) => new FakeExportedObject(impl));
  constructor(public readonly impl: unknown) {}
  export = vi.fn();
  unexport = vi.fn();
  emit_signal = vi.fn();
  emit_property_changed = vi.fn();
}

export class FakeDBusProxy {
  static new_for_bus = vi.fn();
  static new_for_bus_finish = vi.fn();

  private handlers = new Map<number, { signal: string; callback: (...args: unknown[]) => void }>();
  private nextId = 1;
  cached = new Map<string, FakeVariant>();

  call = vi.fn();
  call_finish = vi.fn();

  connect = vi.fn((signal: string, callback: (...args: unknown[]) => void) => {
    const id = this.nextId++;
    this.handlers.set(id, { signal, callback });
    return id;
  });

  disconnect = vi.fn((id: number) => {
    this.handlers.delete(id);
  });

  get_cached_property = vi.fn((name: string) => this.cached.get(name) ?? null);
  nameOwner: string | null = null;
  get_name_owner = vi.fn(() => this.nameOwner);

  emit(signal: string, ...args: unknown[]): void {
    for (const handler of [...this.handlers.values()]) {
      if (handler.signal === signal) handler.callback(this, ...args);
    }
  }

  handlerCount(): number {
    return this.handlers.size;
  }
}

export class FakeCancellable {
  cancelled = false;
  private callbacks: Array<() => void> = [];
  cancel = vi.fn(() => {
    if (this.cancelled) return;
    this.cancelled = true;
    for (const callback of this.callbacks) callback();
  });

  is_cancelled(): boolean {
    return this.cancelled;
  }

  connect(callback: () => void): number {
    if (this.cancelled) callback();
    else this.callbacks.push(callback);
    return this.callbacks.length;
  }
}

export class FakeApplication {
  static instances: FakeApplication[] = [];
  private handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  hold = vi.fn();
  release = vi.fn();
  quit = vi.fn();
  runAsync = vi.fn(async (_argv: string[]) => 0);
  get_dbus_connection = vi.fn(() => fakeSessionBus);
  inactivity_timeout = 0;

  constructor(public readonly props: Record<string, unknown>) {
    FakeApplication.instances.push(this);
  }

  vfunc_dbus_register(_connection: unknown, _path: string): boolean {
    return true;
  }

  vfunc_dbus_unregister(_connection: unknown, _path: string): void {}

  vfunc_activate(): void {}

  vfunc_startup(): void {}

  vfunc_shutdown(): void {}

  connect = vi.fn((signal: string, callback: (...args: unknown[]) => void) => {
    this.handlers.set(signal, [...(this.handlers.get(signal) ?? []), callback]);
    return this.handlers.size;
  });

  emit(signal: string): void {
    for (const callback of this.handlers.get(signal) ?? []) callback(this);
  }
}

/** Name watches by id, so tests can make a watched name appear or vanish. */
export const fakeNameWatches = new Map<
  number,
  { name: string; appeared: ((...args: unknown[]) => void) | null; vanished: ((...args: unknown[]) => void) | null }
>();
let nextWatchId = 1;
const bus_watch_name = vi.fn(
  (
    _bus: unknown,
    name: string,
    _flags: number,
    appeared: ((...args: unknown[]) => void) | null,
    vanished: ((...args: unknown[]) => void) | null,
  ) => {
    const id = nextWatchId++;
    fakeNameWatches.set(id, { name, appeared, vanished });
    return id;
  },
);
const bus_watch_name_on_connection = vi.fn(
  (
    _connection: unknown,
    name: string,
    flags: number,
    appeared: ((...args: unknown[]) => void) | null,
    vanished: ((...args: unknown[]) => void) | null,
  ) => bus_watch_name(null, name, flags, appeared, vanished),
);
const bus_unwatch_name = vi.fn((id: number) => {
  fakeNameWatches.delete(id);
});

/** Makes every watch on `name` see it appear (owner set) or vanish (owner null). */
export const setFakeNameOwner = (name: string, owner: string | null): void => {
  for (const watch of [...fakeNameWatches.values()]) {
    if (watch.name !== name) continue;
    if (owner) watch.appeared?.(fakeSessionBus, name, owner);
    else watch.vanished?.(fakeSessionBus, name);
  }
};

export class FakeSubprocess {
  static spawned: FakeSubprocess[] = [];
  static spawnError: Error | null = null;
  static new = vi.fn((argv: string[], flags: number) => {
    if (FakeSubprocess.spawnError) throw FakeSubprocess.spawnError;
    const proc = new FakeSubprocess(argv, flags);
    FakeSubprocess.spawned.push(proc);
    return proc;
  });

  private waiter?: { cancellable: FakeCancellable | null; callback: (source: FakeSubprocess, result: unknown) => void };
  private status: number | null = null;

  constructor(
    public readonly argv: string[],
    public readonly flags: number,
  ) {}

  wait_async = vi.fn(
    (cancellable: FakeCancellable | null, callback: (source: FakeSubprocess, result: unknown) => void) => {
      this.waiter = { cancellable, callback };
      cancellable?.connect(() => callback(this, 'cancelled'));
    },
  );

  wait_finish = vi.fn((result: unknown) => {
    if (result === 'cancelled') throw new FakeGioError(IOErrorEnum.CANCELLED, 'Operation was cancelled');
    return true;
  });

  force_exit = vi.fn();
  get_if_exited = vi.fn(() => this.status !== null);
  get_exit_status = vi.fn(() => this.status ?? 0);

  /** Test helper: the process exits with `status`. */
  exit(status: number): void {
    this.status = status;
    this.waiter?.callback(this, 'exited');
  }
}

class FakeDBusNodeInfo {
  static new_for_xml = vi.fn((xml: string) => new FakeDBusNodeInfo(xml));
  constructor(public readonly xml: string) {}
  lookup_interface = vi.fn((name: string) => ({ name, xml: this.xml }));
}

const Gio = {
  Settings: Object.assign(FakeSettings, { sync: FakeSettings.sync }),
  SettingsSchemaSource: FakeSettingsSchemaSource,
  SettingsBindFlags: { DEFAULT: 0 },
  File: FakeFile,
  FileCreateFlags: { NONE: 0, PRIVATE: 1, REPLACE_DESTINATION: 2 },
  FileQueryInfoFlags: { NONE: 0 },
  FILE_ATTRIBUTE_STANDARD_SIZE: 'standard::size',
  IOErrorEnum,
  DBus: { session: fakeSessionBus },
  DBusCallFlags: { NONE: 0, NO_AUTO_START: 1 },
  DBusProxyFlags: { NONE: 0, DO_NOT_AUTO_START_AT_CONSTRUCTION: 16 },
  DBusExportedObject: FakeExportedObject,
  DBusProxy: FakeDBusProxy,
  DBusNodeInfo: FakeDBusNodeInfo,
  BusType: { SESSION: 2 },
  Cancellable: FakeCancellable,
  Application: FakeApplication,
  Subprocess: FakeSubprocess,
  SubprocessFlags: { NONE: 0 },
  BusNameWatcherFlags: { NONE: 0 },
  bus_watch_name,
  bus_watch_name_on_connection,
  bus_unwatch_name,
  ApplicationFlags: { DEFAULT_FLAGS: 0, IS_SERVICE: 1 },
  ListStore: class {
    items: unknown[] = [];
    item_type: unknown;
    constructor(props: { item_type: unknown }) {
      this.item_type = props.item_type;
    }
    append(item: unknown) {
      this.items.push(item);
    }
  },
  icon_new_for_string: vi.fn((path: string) => ({ path })),
};

export default Gio;
