import Gio from 'gi://Gio';
import { LocalProvider } from '../../../src/app/remote/local.js';
import { MAX_PAYLOAD_BYTES, ValidationError } from '../../../src/app/validation.js';
import { FakeFile } from '../../mocks/gio.js';

const URI = 'file:///home/user/extensions-sync.json';
const PATH = '/home/user/extensions-sync.json';

beforeEach(() => {
  FakeFile.files.clear();
  FakeFile.failures = {};
});

describe('LocalProvider', () => {
  it('is named Local', () => {
    expect(new LocalProvider(URI).name).toBe('Local');
  });

  it('writes the payload as JSON, creating the file privately', async () => {
    await new LocalProvider(URI).upload({ tweaks: { '/org/gnome/desktop/interface/': 'x' } });
    expect(new TextDecoder().decode(FakeFile.files.get(PATH))).toBe(
      JSON.stringify({ tweaks: { '/org/gnome/desktop/interface/': 'x' } }),
    );
    expect(Gio.File.new_for_uri).toHaveBeenCalledWith(URI);
    const created = vi.mocked(Gio.File.new_for_uri).mock.results[0].value as FakeFile;
    expect(created.lastReplaceFlags).toBe(Gio.FileCreateFlags.PRIVATE);
  });

  it('reads and validates the backup', async () => {
    FakeFile.files.set(PATH, new TextEncoder().encode('{"extensions":{"a@b":{},"bad":{}}}'));
    await expect(new LocalProvider(URI).download()).resolves.toEqual({ extensions: { 'a@b': {} } });
  });

  it('refuses backups larger than the size limit before reading them', async () => {
    FakeFile.files.set(PATH, new Uint8Array(MAX_PAYLOAD_BYTES + 1));
    const load = vi.spyOn(FakeFile.prototype, 'load_contents_async');
    await expect(new LocalProvider(URI).download()).rejects.toEqual(
      new ValidationError(`backup file exceeds ${MAX_PAYLOAD_BYTES} bytes`),
    );
    expect(load).not.toHaveBeenCalled();
  });

  it('accepts a backup exactly at the size limit', async () => {
    const text = `{"x":"${'a'.repeat(MAX_PAYLOAD_BYTES - 8)}"}`;
    FakeFile.files.set(PATH, new TextEncoder().encode(text));
    await expect(new LocalProvider(URI).download()).resolves.toEqual({});
  });

  it('rejects a backup that is not JSON', async () => {
    FakeFile.files.set(PATH, new TextEncoder().encode('not json'));
    await expect(new LocalProvider(URI).download()).rejects.toEqual(new ValidationError('payload is not valid JSON'));
  });

  it('propagates a missing backup file', async () => {
    await expect(new LocalProvider(URI).download()).rejects.toThrow('No such file');
  });

  it.each([
    '',
    'https://example.com/backup.json',
    'smb://server/share/backup.json',
    '/home/user/a.json',
    'file://host/a',
  ])('refuses a non-local backup location %j', async (uri) => {
    await expect(new LocalProvider(uri).download()).rejects.toEqual(
      new ValidationError('backup location must be a local file URI'),
    );
    await expect(new LocalProvider(uri).upload({})).rejects.toEqual(
      new ValidationError('backup location must be a local file URI'),
    );
    expect(Gio.File.new_for_uri).not.toHaveBeenCalled();
  });
});
