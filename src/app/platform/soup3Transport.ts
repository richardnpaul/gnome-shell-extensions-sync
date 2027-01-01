import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import { HttpRequest, HttpResponse, HttpTransport } from '../remote/types.js';
import { MAX_PAYLOAD_BYTES, ValidationError } from '../validation.js';

const CHUNK_SIZE = 64 * 1024;
const TIMEOUT_SECONDS = 30;
const USER_AGENT = 'extensions-sync';

const send = (session: Soup.Session, message: Soup.Message) =>
  new Promise<Gio.InputStream>((resolve, reject) => {
    session.send_async(message, GLib.PRIORITY_DEFAULT, null, (_source, result) => {
      try {
        resolve(session.send_finish(result));
      } catch (error) {
        reject(error);
      }
    });
  });

const readChunk = (stream: Gio.InputStream) =>
  new Promise<Uint8Array>((resolve) => {
    stream.read_bytes_async(CHUNK_SIZE, GLib.PRIORITY_DEFAULT, null, (_source, result) => {
      resolve(stream.read_bytes_finish(result).get_data() ?? new Uint8Array());
    });
  });

const close = (stream: Gio.InputStream) =>
  new Promise<void>((resolve) => {
    stream.close_async(GLib.PRIORITY_DEFAULT, null, (_source, result) => {
      stream.close_finish(result);
      resolve();
    });
  });

/** Reads the whole stream, refusing bodies larger than MAX_PAYLOAD_BYTES. */
const readLimited = async (stream: Gio.InputStream): Promise<Uint8Array> => {
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (let chunk = await readChunk(stream); chunk.length > 0; chunk = await readChunk(stream)) {
      total += chunk.length;
      if (total > MAX_PAYLOAD_BYTES) {
        throw new ValidationError(`response exceeds ${MAX_PAYLOAD_BYTES} bytes`);
      }
      chunks.push(chunk);
    }
  } finally {
    await close(stream);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
};

export class Soup3Transport implements HttpTransport {
  constructor(
    private readonly session: Soup.Session = new Soup.Session({ timeout: TIMEOUT_SECONDS, user_agent: USER_AGENT }),
  ) {}

  async request(request: HttpRequest): Promise<HttpResponse> {
    if (!request.url.startsWith('https://')) {
      throw new ValidationError('only HTTPS requests are allowed');
    }
    const message = Soup.Message.new(request.method, request.url);
    if (!message) {
      throw new ValidationError('invalid request URL');
    }
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      message.request_headers.append(name, value);
    }
    if (request.body !== undefined) {
      message.set_request_body_from_bytes('application/json', new GLib.Bytes(new TextEncoder().encode(request.body)));
    }

    const body = await readLimited(await send(this.session, message));
    const status = message.get_status();
    return { status, statusText: Soup.status_get_phrase(status), body: new TextDecoder().decode(body) };
  }
}
