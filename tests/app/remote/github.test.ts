import { GithubProvider } from '../../../src/app/remote/github.js';
import { RemoteError } from '../../../src/app/remote/types.js';
import { ValidationError } from '../../../src/app/validation.js';
import { TOKEN, credentials, expectNoTokenLeak, http } from './helpers.js';

const GIST = 'f545156c0083f7eaefa44ab69df4ec37';
const gistBody = (files: Record<string, unknown>) => JSON.stringify({ files });

describe('GithubProvider', () => {
  it('is named GitHub and reads github credentials', async () => {
    const store = credentials(TOKEN, GIST);
    const provider = new GithubProvider(store, http({ body: gistBody({}) }));
    expect(provider.name).toBe('GitHub');
    await provider.download();
    expect(store.getProviderCredentials).toHaveBeenCalledWith('github');
  });

  describe('upload', () => {
    it('patches the gist with one file per present section', async () => {
      const transport = http();
      await new GithubProvider(credentials(TOKEN, GIST), transport).upload({
        extensions: { 'a@b': {} },
        tweaks: { '/org/gnome/desktop/interface/': 'x' },
      });
      expect(transport.request).toHaveBeenCalledWith({
        method: 'PATCH',
        url: `https://api.github.com/gists/${GIST}`,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({
          description: 'Extensions Sync',
          files: {
            extensions: { content: JSON.stringify({ 'a@b': {} }) },
            tweaks: { content: JSON.stringify({ '/org/gnome/desktop/interface/': 'x' }) },
          },
        }),
      });
    });

    it('fails on a non-200 response without leaking the token', async () => {
      const error = await expectNoTokenLeak(
        new GithubProvider(credentials(TOKEN, GIST), http({ status: 401, statusText: 'Unauthorized' })).upload({}),
      );
      expect(error).toEqual(new RemoteError('GitHub responded 401 Unauthorized'));
    });
  });

  describe('download', () => {
    it('gets the gist and validates each section', async () => {
      const transport = http({
        body: gistBody({
          extensions: { content: JSON.stringify({ 'a@b': {}, '../evil@x': {} }) },
          keybindings: { content: JSON.stringify({ '/org/gnome/shell/keybindings/': 'k' }) },
          'unrelated.txt': { content: 'ignored' },
        }),
      });
      const data = await new GithubProvider(credentials(TOKEN, GIST), transport).download();
      expect(data).toEqual({ extensions: { 'a@b': {} }, keybindings: { '/org/gnome/shell/keybindings/': 'k' } });
      expect(transport.request).toHaveBeenCalledWith({
        method: 'GET',
        url: `https://api.github.com/gists/${GIST}`,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
    });

    it('skips sections whose file content is not valid JSON or not a string', async () => {
      const data = await new GithubProvider(
        credentials(TOKEN, GIST),
        http({
          body: gistBody({
            extensions: { content: '{truncated', truncated: true },
            tweaks: { content: 5 },
            keybindings: 'not an object',
          }),
        }),
      ).download();
      expect(data).toEqual({});
      expect(vi.mocked(console.warn).mock.calls).toEqual([
        [
          '[extensions-sync] [github] skipping unreadable gist file extensions: ValidationError: payload is not valid JSON',
        ],
        ['[extensions-sync] [github] skipping unreadable gist file keybindings: ValidationError: malformed gist file'],
        ['[extensions-sync] [github] skipping unreadable gist file tweaks: ValidationError: malformed gist file'],
      ]);
    });

    it('ignores section names inherited from the prototype', async () => {
      const data = await new GithubProvider(
        credentials(TOKEN, GIST),
        http({ body: '{"files":{"__proto__":{"extensions":{"content":"{}"}}}}' }),
      ).download();
      expect(data).toEqual({});
      expect(console.warn).not.toHaveBeenCalled();
    });

    it.each(['[]', '{"files":[]}', '{"files":null}', '"text"', '{}'])(
      'rejects an unexpected gist response %s',
      async (body) => {
        await expect(new GithubProvider(credentials(TOKEN, GIST), http({ body })).download()).rejects.toEqual(
          new ValidationError('unexpected gist response'),
        );
      },
    );

    it('rejects a response that is not JSON', async () => {
      await expect(new GithubProvider(credentials(TOKEN, GIST), http({ body: '<html>' })).download()).rejects.toEqual(
        new ValidationError('payload is not valid JSON'),
      );
    });

    it('fails on a non-200 response without leaking the token', async () => {
      const error = await expectNoTokenLeak(
        new GithubProvider(credentials(TOKEN, GIST), http({ status: 404, statusText: 'Not Found' })).download(),
      );
      expect(error).toEqual(new RemoteError('GitHub responded 404 Not Found'));
    });
  });

  describe('credentials', () => {
    it.each([
      [undefined, GIST],
      [TOKEN, undefined],
      ['', GIST],
      [TOKEN, ''],
    ])('fails when the token (%s) or gist id (%s) is missing', async (token, gist) => {
      const transport = http();
      await expect(new GithubProvider(credentials(token, gist), transport).download()).rejects.toEqual(
        new RemoteError('missing GitHub credentials'),
      );
      await expect(new GithubProvider(credentials(token, gist), transport).upload({})).rejects.toEqual(
        new RemoteError('missing GitHub credentials'),
      );
      expect(transport.request).not.toHaveBeenCalled();
    });

    it.each(['../../user/repos', 'abc?x=1', 'abc#frag', 'zzz'])('refuses an invalid gist id %j', async (gist) => {
      const transport = http();
      await expect(new GithubProvider(credentials(TOKEN, gist), transport).download()).rejects.toEqual(
        new ValidationError('invalid gist id'),
      );
      expect(transport.request).not.toHaveBeenCalled();
    });
  });
});
