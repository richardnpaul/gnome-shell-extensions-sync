import { vi } from 'vitest';

export class FakeMessage {
  static new = vi.fn((method: string, url: string): FakeMessage | null => new FakeMessage(method, url));
  headers: Array<[string, string]> = [];
  body?: { type: string; bytes: { get_data(): Uint8Array } };
  status = 200;
  request_headers = { append: vi.fn((name: string, value: string) => this.headers.push([name, value])) };
  constructor(
    public readonly method: string,
    public readonly url: string,
  ) {}
  set_request_body_from_bytes(type: string, bytes: { get_data(): Uint8Array }) {
    this.body = { type, bytes };
  }
  get_status(): number {
    return this.status;
  }
}

/** An input stream that yields the given chunks. */
export class FakeInputStream {
  closed = false;
  reads: number[] = [];
  constructor(private readonly chunks: Uint8Array[]) {}
  read_bytes_async(count: number, _prio: number, _c: unknown, cb: (s: unknown, r: unknown) => void) {
    this.reads.push(count);
    cb(this, 'read');
  }
  read_bytes_finish(_r: unknown) {
    // Like GLib.Bytes, an empty buffer (end of stream) has no data.
    const data = this.chunks.shift();
    return { get_data: () => data ?? null, get_size: () => data?.length ?? 0 };
  }
  close_async(_prio: number, _c: unknown, cb: (s: unknown, r: unknown) => void) {
    cb(this, 'close');
  }
  close_finish(_r: unknown) {
    this.closed = true;
    return true;
  }
}

export class FakeSession {
  static instances: FakeSession[] = [];
  stream: FakeInputStream = new FakeInputStream([]);
  error: Error | null = null;
  sent: FakeMessage[] = [];
  constructor(public readonly props: Record<string, unknown> = {}) {
    FakeSession.instances.push(this);
  }
  send_async(message: FakeMessage, _prio: number, _c: unknown, cb: (s: unknown, r: unknown) => void) {
    this.sent.push(message);
    cb(this, 'send');
  }
  send_finish(_r: unknown) {
    if (this.error) throw this.error;
    return this.stream;
  }
}

const Soup = {
  Message: FakeMessage,
  Session: FakeSession,
  status_get_phrase: vi.fn((code: number) => `phrase-${code}`),
};

export default Soup;
