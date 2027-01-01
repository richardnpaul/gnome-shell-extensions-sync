/**
 * Validators for untrusted input.
 *
 * Everything downloaded from a sync provider (gist, snippet, backup file) is
 * user input. It is size-limited, parsed into null-prototype objects from
 * allow-listed keys only, and every identifier is checked against a strict
 * grammar before it is used in a URL, file path, D-Bus call or settings write.
 */
import { logger } from '../shared/utils.js';
import { KEYBINDING_PATHS, TWEAK_PATHS } from './data/paths.js';
import { ExtensionsData, SettingsDump, SyncData } from './data/types.js';

const log = logger('validation');

export const MAX_PAYLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_EXTENSIONS = 500;
export const MAX_SCHEMA_PATHS = 100;

const MAX_UUID_LENGTH = 128;
const MAX_DCONF_PATH_LENGTH = 512;

const UUID_PATTERN = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/;
const DCONF_DIR_PATTERN = /^\/(?:[A-Za-z0-9_.-]+\/)*$/;
const GIST_ID_PATTERN = /^[0-9a-f]{1,64}$/i;
const SNIPPET_ID_PATTERN = /^[0-9]{1,20}$/;
// eslint-disable-next-line no-control-regex
const LOCAL_FILE_URI_PATTERN = /^file:\/\/\/[^\u0000-\u001f]+$/;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const isValidUuid = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_UUID_LENGTH && UUID_PATTERN.test(value) && !value.includes('..');

export const isValidDconfDir = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= MAX_DCONF_PATH_LENGTH &&
  DCONF_DIR_PATTERN.test(value) &&
  !value.split('/').some((segment) => segment === '.' || segment === '..');

export const isValidGistId = (value: unknown): value is string =>
  typeof value === 'string' && GIST_ID_PATTERN.test(value);

export const isValidSnippetId = (value: unknown): value is string =>
  typeof value === 'string' && SNIPPET_ID_PATTERN.test(value);

export const isLocalFileUri = (value: unknown): value is string =>
  typeof value === 'string' && LOCAL_FILE_URI_PATTERN.test(value);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parses JSON text after enforcing the payload size limit. */
export const parseJson = (text: string): unknown => {
  if (new TextEncoder().encode(text).length > MAX_PAYLOAD_BYTES) {
    throw new ValidationError(`payload exceeds ${MAX_PAYLOAD_BYTES} bytes`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError('payload is not valid JSON');
  }
};

const parseDump = (section: string, value: Record<string, unknown>, isAllowed: (path: string) => boolean) => {
  const dump: SettingsDump = Object.create(null);
  for (const path of Object.keys(value)) {
    const text = value[path];
    if (!isAllowed(path)) {
      log.warn(`dropping ${section} entry with a disallowed path`);
    } else if (typeof text !== 'string') {
      log.warn(`dropping ${section} entry with a non-string value`);
    } else {
      dump[path] = text;
    }
  }
  return dump;
};

const requireSection = (section: string, value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) {
    throw new ValidationError(`${section} section must be an object`);
  }
  return value;
};

const parseExtensions = (value: unknown): ExtensionsData => {
  const record = requireSection('extensions', value);
  const uuids = Object.keys(record);
  if (uuids.length > MAX_EXTENSIONS) {
    throw new ValidationError('too many extensions in payload');
  }
  const extensions: ExtensionsData = Object.create(null);
  for (const uuid of uuids) {
    const settings = record[uuid];
    if (!isValidUuid(uuid)) {
      log.warn('dropping extension with an invalid uuid');
    } else if (!isRecord(settings)) {
      log.warn('dropping extension with malformed settings');
    } else if (Object.keys(settings).length > MAX_SCHEMA_PATHS) {
      throw new ValidationError('too many settings paths for an extension');
    } else {
      extensions[uuid] = parseDump('extension settings', settings, isValidDconfDir);
    }
  }
  return extensions;
};

/** Converts an untrusted, already JSON-parsed payload into validated SyncData. */
export const parseSyncData = (input: unknown): SyncData => {
  if (!isRecord(input)) {
    throw new ValidationError('payload must be an object');
  }
  const data: SyncData = Object.create(null);
  if (Object.hasOwn(input, 'extensions')) {
    data.extensions = parseExtensions(input.extensions);
  }
  if (Object.hasOwn(input, 'keybindings')) {
    data.keybindings = parseDump('keybindings', requireSection('keybindings', input.keybindings), (path) =>
      KEYBINDING_PATHS.includes(path),
    );
  }
  if (Object.hasOwn(input, 'tweaks')) {
    data.tweaks = parseDump('tweaks', requireSection('tweaks', input.tweaks), (path) => TWEAK_PATHS.includes(path));
  }
  return data;
};
