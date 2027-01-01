import Gio from 'gi://Gio';
import { fileSize, readFile, writeFile } from '../platform/files.js';
import { SyncData } from '../data/types.js';
import { MAX_PAYLOAD_BYTES, ValidationError, isLocalFileUri, parseJson, parseSyncData } from '../validation.js';
import { RemoteProvider } from './types.js';

export class LocalProvider implements RemoteProvider {
  readonly name = 'Local';

  constructor(private readonly location: string) {}

  async upload(data: SyncData): Promise<void> {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    await writeFile(this.file(), bytes, Gio.FileCreateFlags.PRIVATE);
  }

  async download(): Promise<SyncData> {
    const file = this.file();
    if ((await fileSize(file)) > MAX_PAYLOAD_BYTES) {
      throw new ValidationError(`backup file exceeds ${MAX_PAYLOAD_BYTES} bytes`);
    }
    const text = new TextDecoder().decode(await readFile(file));
    return parseSyncData(parseJson(text));
  }

  private file(): Gio.File {
    if (!isLocalFileUri(this.location)) {
      throw new ValidationError('backup location must be a local file URI');
    }
    return Gio.File.new_for_uri(this.location);
  }
}
