import {
  MAX_EXTENSIONS,
  MAX_PAYLOAD_BYTES,
  MAX_SCHEMA_PATHS,
  ValidationError,
  isLocalFileUri,
  isValidDconfDir,
  isValidGistId,
  isValidSnippetId,
  isValidUuid,
  parseJson,
  parseSyncData,
} from '../../src/app/validation.js';

describe('app/validation', () => {
  it('exposes the documented limits', () => {
    expect(MAX_PAYLOAD_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_EXTENSIONS).toBe(500);
    expect(MAX_SCHEMA_PATHS).toBe(100);
  });

  it('ValidationError is an Error with its own name', () => {
    const error = new ValidationError('bad');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ValidationError');
    expect(error.message).toBe('bad');
  });

  describe('isValidUuid', () => {
    it.each([
      ['dash-to-dock@micxgx.gmail.com', true],
      ['user-theme@gnome-shell-extensions.gcampax.github.com', true],
      ['A_b.c-1@x', true],
      [`${'a'.repeat(64)}@${'b'.repeat(63)}`, true],
      [`${'a'.repeat(64)}@${'b'.repeat(64)}`, false],
      ['../../../.config@evil', false],
      ['a..b@c', false],
      ['a@b..c', false],
      ['no-at-sign', false],
      ['two@at@signs', false],
      ['@leading', false],
      ['trailing@', false],
      ['a/b@c', false],
      ['a@b/c', false],
      ['a b@c', false],
      ['a@b; rm -rf ~', false],
      ['a@b\n', false],
      ['__proto__', false],
      ['', false],
      [42, false],
      [null, false],
    ])('%j -> %s', (value, expected) => {
      expect(isValidUuid(value)).toBe(expected);
    });
  });

  describe('isValidDconfDir', () => {
    it.each([
      ['/', true],
      ['/org/gnome/shell/extensions/dash-to-dock/', true],
      ['/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/', true],
      ['/a.b_c-d/', true],
      [`/${'a'.repeat(510)}/`, true],
      [`/${'a'.repeat(511)}/`, false],
      ['/org/gnome', false],
      ['org/gnome/', false],
      ['/org//gnome/', false],
      ['/org/../etc/', false],
      ['/org/./gnome/', false],
      ['/../', false],
      ['/org/gnome/ < /etc/passwd; #/', false],
      ['/org/$(touch x)/', false],
      ['/org/gnome/\n', false],
      ['/org/gnome/`id`/', false],
      ['', false],
      [undefined, false],
    ])('%j -> %s', (value, expected) => {
      expect(isValidDconfDir(value)).toBe(expected);
    });
  });

  describe('isValidGistId', () => {
    it.each([
      ['f545156c0083f7eaefa44ab69df4ec37', true],
      ['ABCDEF0123', true],
      ['a'.repeat(64), true],
      ['a'.repeat(65), false],
      ['', false],
      ['../users', false],
      ['abc?x=1', false],
      ['abc/def', false],
      ['xyz', false],
      [123, false],
    ])('%j -> %s', (value, expected) => {
      expect(isValidGistId(value)).toBe(expected);
    });
  });

  describe('isValidSnippetId', () => {
    it.each([
      ['324234234', true],
      ['1'.repeat(20), true],
      ['1'.repeat(21), false],
      ['', false],
      ['12a', false],
      ['12/raw', false],
      ['-1', false],
      [12, false],
    ])('%j -> %s', (value, expected) => {
      expect(isValidSnippetId(value)).toBe(expected);
    });
  });

  describe('isLocalFileUri', () => {
    it.each([
      ['file:///home/user/extensions-sync.json', true],
      ['file:///tmp/a%20b.json', true],
      ['file://remote-host/share/a.json', false],
      ['file:/home/user/a.json', false],
      ['https://example.com/a.json', false],
      ['smb://host/a.json', false],
      ['/home/user/a.json', false],
      ['file:///home/user/a.json\n', false],
      ['smb://host/file:///a.json', false],
      [['file:///home/user/a.json'], false],
      ['', false],
      [null, false],
    ])('%j -> %s', (value, expected) => {
      expect(isLocalFileUri(value)).toBe(expected);
    });
  });

  describe('parseJson', () => {
    it('parses JSON within the size limit', () => {
      expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    });

    it('accepts a payload exactly at the byte limit', () => {
      const text = `"${'a'.repeat(MAX_PAYLOAD_BYTES - 2)}"`;
      expect(parseJson(text)).toHaveLength(MAX_PAYLOAD_BYTES - 2);
    });

    it('rejects payloads over the byte limit, counting multi-byte characters', () => {
      const text = `"${'é'.repeat(MAX_PAYLOAD_BYTES / 2)}"`;
      expect(text.length).toBeLessThan(MAX_PAYLOAD_BYTES);
      expect(() => parseJson(text)).toThrow(new ValidationError('payload exceeds 5242880 bytes'));
    });

    it('wraps syntax errors in a ValidationError', () => {
      expect(() => parseJson('{not json')).toThrow(new ValidationError('payload is not valid JSON'));
    });
  });

  describe('parseSyncData', () => {
    it.each([null, 'text', 42, [], true])('rejects a non-object payload %j', (value) => {
      expect(() => parseSyncData(value)).toThrow(new ValidationError('payload must be an object'));
    });

    it('returns no sections for an empty object', () => {
      const result = parseSyncData({});
      expect(result).toEqual({});
      expect(Object.getPrototypeOf(result)).toBeNull();
    });

    it('keeps allow-listed keybinding and tweak paths with string values', () => {
      const result = parseSyncData({
        keybindings: { '/org/gnome/shell/keybindings/': "[/]\ntoggle-overview=['<Super>s']\n" },
        tweaks: { '/org/gnome/desktop/interface/': "[/]\nclock-format='24h'\n" },
      });
      expect(result.keybindings).toEqual({ '/org/gnome/shell/keybindings/': "[/]\ntoggle-overview=['<Super>s']\n" });
      expect(result.tweaks).toEqual({ '/org/gnome/desktop/interface/': "[/]\nclock-format='24h'\n" });
      expect(Object.getPrototypeOf(result.keybindings)).toBeNull();
      expect(Object.getPrototypeOf(result.tweaks)).toBeNull();
    });

    it('drops keybinding/tweak paths that are not allow-listed (command injection attempts)', () => {
      const result = parseSyncData({
        keybindings: {
          '/org/gnome/shell/keybindings/; touch /tmp/pwned #': 'x',
          '/org/gnome/desktop/interface/': 'wrong section',
          '/org/gnome/mutter/keybindings/': 'ok',
        },
        tweaks: { '/org/gnome/shell/keybindings/': 'wrong section', '/': 'root' },
      });
      expect(result.keybindings).toEqual({ '/org/gnome/mutter/keybindings/': 'ok' });
      expect(result.tweaks).toEqual({});
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping keybindings entry with a disallowed path',
      );
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping tweaks entry with a disallowed path',
      );
    });

    it('drops entries whose values are not strings', () => {
      const result = parseSyncData({
        keybindings: { '/org/gnome/shell/keybindings/': { nested: true }, '/org/gnome/mutter/keybindings/': 1 },
      });
      expect(result.keybindings).toEqual({});
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping keybindings entry with a non-string value',
      );
    });

    it.each([
      ['keybindings', []],
      ['tweaks', 'text'],
      ['keybindings', null],
      ['extensions', 5],
    ])('rejects a malformed %s section %j', (section, value) => {
      expect(() => parseSyncData({ [section]: value })).toThrow(
        new ValidationError(`${section} section must be an object`),
      );
    });

    it('keeps extensions with valid UUIDs and dconf paths', () => {
      const result = parseSyncData({
        extensions: {
          'dash-to-dock@micxgx.gmail.com': { '/org/gnome/shell/extensions/dash-to-dock/': '[/]\ndock-fixed=true\n' },
          'no-settings@example.com': {},
        },
      });
      expect(result.extensions).toEqual({
        'dash-to-dock@micxgx.gmail.com': { '/org/gnome/shell/extensions/dash-to-dock/': '[/]\ndock-fixed=true\n' },
        'no-settings@example.com': {},
      });
      expect(Object.getPrototypeOf(result.extensions)).toBeNull();
      expect(Object.getPrototypeOf(result.extensions!['no-settings@example.com'])).toBeNull();
    });

    it('drops extensions with invalid UUIDs (path traversal attempts)', () => {
      const result = parseSyncData({
        extensions: { '../../../../.config/autostart@x': {}, 'ok@example.com': {} },
      });
      expect(Object.keys(result.extensions!)).toEqual(['ok@example.com']);
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping extension with an invalid uuid',
      );
    });

    it('drops extensions whose settings are not an object', () => {
      const result = parseSyncData({ extensions: { 'a@b': 'text', 'c@d': [], 'e@f': null } });
      expect(result.extensions).toEqual({});
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping extension with malformed settings',
      );
    });

    it('drops extension settings with invalid dconf paths or non-string values', () => {
      const result = parseSyncData({
        extensions: {
          'a@b': {
            '/org/gnome/shell/extensions/a/': 'ok',
            '/org/../../etc/': 'traversal',
            '/org/x; rm -rf ~/': 'injection',
            '/org/gnome/shell/extensions/b/': 7,
          },
        },
      });
      expect(result.extensions).toEqual({ 'a@b': { '/org/gnome/shell/extensions/a/': 'ok' } });
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping extension settings entry with a disallowed path',
      );
      expect(console.warn).toHaveBeenCalledWith(
        '[extensions-sync] [validation] dropping extension settings entry with a non-string value',
      );
    });

    it('rejects payloads with too many extensions', () => {
      const extensions = Object.fromEntries(
        Array.from({ length: MAX_EXTENSIONS + 1 }, (_, i) => [`ext${i}@example.com`, {}]),
      );
      expect(() => parseSyncData({ extensions })).toThrow(new ValidationError('too many extensions in payload'));
    });

    it('accepts exactly the maximum number of extensions', () => {
      const extensions = Object.fromEntries(Array.from({ length: MAX_EXTENSIONS }, (_, i) => [`e${i}@x`, {}]));
      expect(Object.keys(parseSyncData({ extensions }).extensions!)).toHaveLength(MAX_EXTENSIONS);
    });

    it('rejects an extension with too many schema paths', () => {
      const paths = Object.fromEntries(Array.from({ length: MAX_SCHEMA_PATHS + 1 }, (_, i) => [`/p${i}/`, '']));
      expect(() => parseSyncData({ extensions: { 'a@b': paths } })).toThrow(
        new ValidationError('too many settings paths for an extension'),
      );
    });

    it('accepts exactly the maximum number of schema paths', () => {
      const paths = Object.fromEntries(Array.from({ length: MAX_SCHEMA_PATHS }, (_, i) => [`/p${i}/`, '']));
      expect(Object.keys(parseSyncData({ extensions: { 'a@b': paths } }).extensions!['a@b'])).toHaveLength(
        MAX_SCHEMA_PATHS,
      );
    });

    it('ignores prototype-polluting keys at every level', () => {
      const payload = JSON.parse(
        '{"__proto__":{"extensions":{"evil@x":{}}},"constructor":{},' +
          '"extensions":{"__proto__":{"polluted":true},"ok@x":{"__proto__":"x","constructor":"y"}},' +
          '"tweaks":{"__proto__":"x","prototype":"y"}}',
      );
      const result = parseSyncData(payload);
      expect(Object.keys(result)).toEqual(['extensions', 'tweaks']);
      expect(Object.keys(result.extensions!)).toEqual(['ok@x']);
      expect(result.extensions!['ok@x']).toEqual({});
      expect(result.tweaks).toEqual({});
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('ignores unknown top-level sections and inherited properties', () => {
      const inherited = Object.create({ tweaks: { '/org/gnome/desktop/interface/': 'x' } });
      inherited.unknown = { a: 1 };
      expect(parseSyncData(inherited)).toEqual({});
    });
  });
});
