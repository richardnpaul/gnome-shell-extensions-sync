import Gio from 'gi://Gio';
import { fileSize, readFile, writeFile } from '../../../src/app/platform/files.js';
import { FakeFile } from '../../mocks/gio.js';

const file = (path: string) => new FakeFile(path) as unknown as Gio.File;

beforeEach(() => {
  FakeFile.files.clear();
  FakeFile.dirs.clear();
  FakeFile.failures = {};
});

describe('app/platform/files', () => {
  it('reads file contents', async () => {
    FakeFile.files.set('/a', new Uint8Array([1, 2]));
    await expect(readFile(file('/a'))).resolves.toEqual(new Uint8Array([1, 2]));
  });

  it('rejects when reading fails', async () => {
    await expect(readFile(file('/missing'))).rejects.toThrow('No such file');
  });

  it('writes file contents with the given flags', async () => {
    const target = new FakeFile('/b');
    await writeFile(target as unknown as Gio.File, new Uint8Array([3]), Gio.FileCreateFlags.PRIVATE);
    expect(FakeFile.files.get('/b')).toEqual(new Uint8Array([3]));
    expect(target.lastReplaceFlags).toBe(Gio.FileCreateFlags.PRIVATE);
  });

  it('writes with no flags by default', async () => {
    const target = new FakeFile('/b');
    await writeFile(target as unknown as Gio.File, new Uint8Array([3]));
    expect(target.lastReplaceFlags).toBe(Gio.FileCreateFlags.NONE);
  });

  it('never leaves a backup copy of the previous contents', async () => {
    const target = new FakeFile('/b');
    await writeFile(target as unknown as Gio.File, new Uint8Array([3]));
    expect(target.lastReplaceBackup).toBe(false);
  });

  it('rejects when writing fails', async () => {
    FakeFile.failures.replace = new Error('read-only');
    await expect(writeFile(file('/b'), new Uint8Array())).rejects.toThrow('read-only');
  });

  it('returns the file size', async () => {
    FakeFile.files.set('/c', new Uint8Array(7));
    await expect(fileSize(file('/c'))).resolves.toBe(7);
  });

  it('rejects when the size cannot be queried', async () => {
    await expect(fileSize(file('/missing'))).rejects.toThrow('No such file');
  });
});
