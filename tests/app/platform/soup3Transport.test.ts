import { Soup3Transport } from '../../../src/app/platform/soup3Transport.js';
import { MAX_PAYLOAD_BYTES, ValidationError } from '../../../src/app/validation.js';
import { FakeInputStream, FakeMessage, FakeSession } from '../../mocks/soup.js';

const encode = (text: string) => new TextEncoder().encode(text);

const setup = (chunks: Uint8Array[], status = 200) => {
  const session = new FakeSession();
  session.stream = new FakeInputStream(chunks);
  vi.mocked(FakeMessage.new).mockImplementation((method: string, url: string) => {
    const message = new FakeMessage(method, url);
    message.status = status;
    return message;
  });
  return { session, transport: new Soup3Transport(session as any) };
};

describe('Soup3Transport', () => {
  it('creates a session with a timeout and a neutral user agent by default', () => {
    FakeSession.instances = [];
    expect(new Soup3Transport()).toBeDefined();
    expect(FakeSession.instances[0].props).toEqual({ timeout: 30, user_agent: 'extensions-sync' });
  });

  it('sends the request and returns the status and body', async () => {
    const { session, transport } = setup([encode('{"a":'), encode('1}')], 201);
    const response = await transport.request({
      method: 'PATCH',
      url: 'https://api.github.com/gists/abc',
      headers: { Authorization: 'token t', Accept: 'application/json' },
      body: '{"x":1}',
    });

    expect(response).toEqual({ status: 201, statusText: 'phrase-201', body: '{"a":1}' });
    const message = session.sent[0];
    expect([message.method, message.url]).toEqual(['PATCH', 'https://api.github.com/gists/abc']);
    expect(message.headers).toEqual([
      ['Authorization', 'token t'],
      ['Accept', 'application/json'],
    ]);
    expect(message.body!.type).toBe('application/json');
    expect(new TextDecoder().decode(message.body!.bytes.get_data())).toBe('{"x":1}');
    expect(session.stream.reads.every((count) => count === 65536)).toBe(true);
    expect(session.stream.closed).toBe(true);
  });

  it('sends no body or headers when none are given', async () => {
    const { session, transport } = setup([]);
    await expect(transport.request({ method: 'GET', url: 'https://x.test/' })).resolves.toEqual({
      status: 200,
      statusText: 'phrase-200',
      body: '',
    });
    expect(session.sent[0].body).toBeUndefined();
    expect(session.sent[0].headers).toEqual([]);
  });

  it('sends an empty body when the body is an empty string', async () => {
    const { session, transport } = setup([]);
    await transport.request({ method: 'PUT', url: 'https://x.test/', body: '' });
    expect(session.sent[0].body!.bytes.get_data()).toEqual(new Uint8Array());
  });

  it.each(['http://api.github.com/gists/x', 'file:///etc/passwd', 'ftp://x', ' https://x'])(
    'refuses non-HTTPS URL %j',
    async (url) => {
      const { session, transport } = setup([]);
      await expect(transport.request({ method: 'GET', url })).rejects.toThrow(
        new ValidationError('only HTTPS requests are allowed'),
      );
      expect(session.sent).toHaveLength(0);
    },
  );

  it('refuses URLs Soup cannot parse', async () => {
    const { transport } = setup([]);
    vi.mocked(FakeMessage.new).mockReturnValue(null);
    await expect(transport.request({ method: 'GET', url: 'https://bad url' })).rejects.toThrow(
      new ValidationError('invalid request URL'),
    );
  });

  it('accepts a body exactly at the size limit', async () => {
    const { transport } = setup([new Uint8Array(MAX_PAYLOAD_BYTES)]);
    const response = await transport.request({ method: 'GET', url: 'https://x.test/' });
    expect(response.body).toHaveLength(MAX_PAYLOAD_BYTES);
  });

  it('stops reading and closes the stream once the body exceeds the size limit', async () => {
    const { session, transport } = setup([new Uint8Array(MAX_PAYLOAD_BYTES), new Uint8Array(1), new Uint8Array(9)]);
    await expect(transport.request({ method: 'GET', url: 'https://x.test/' })).rejects.toThrow(
      new ValidationError(`response exceeds ${MAX_PAYLOAD_BYTES} bytes`),
    );
    expect(session.stream.reads).toHaveLength(2);
    expect(session.stream.closed).toBe(true);
  });

  it('propagates network errors', async () => {
    const { session, transport } = setup([]);
    session.error = new Error('Could not resolve host');
    await expect(transport.request({ method: 'GET', url: 'https://x.test/' })).rejects.toThrow(
      'Could not resolve host',
    );
  });
});
