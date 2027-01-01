import { GitlabProvider } from '../../../src/app/remote/gitlab.js';
import { RemoteError } from '../../../src/app/remote/types.js';
import { ValidationError } from '../../../src/app/validation.js';
import { TOKEN, credentials, expectNoTokenLeak, http } from './helpers.js';

const SNIPPET = '324234234';

describe('GitlabProvider', () => {
  it('is named GitLab and reads gitlab credentials', async () => {
    const store = credentials(TOKEN, SNIPPET);
    const provider = new GitlabProvider(store, http({ body: '{}' }));
    expect(provider.name).toBe('GitLab');
    await provider.download();
    expect(store.getProviderCredentials).toHaveBeenCalledWith('gitlab');
  });

  it('uploads the whole payload as the snippet content', async () => {
    const transport = http();
    const data = { keybindings: { '/org/gnome/shell/keybindings/': 'k' } };
    await new GitlabProvider(credentials(TOKEN, SNIPPET), transport).upload(data);
    expect(transport.request).toHaveBeenCalledWith({
      method: 'PUT',
      url: `https://gitlab.com/api/v4/snippets/${SNIPPET}`,
      headers: { 'PRIVATE-TOKEN': TOKEN },
      body: JSON.stringify({ title: 'Extensions Sync', content: JSON.stringify(data) }),
    });
  });

  it('fails an upload on a non-200 response without leaking the token', async () => {
    const error = await expectNoTokenLeak(
      new GitlabProvider(credentials(TOKEN, SNIPPET), http({ status: 403, statusText: 'Forbidden' })).upload({}),
    );
    expect(error).toEqual(new RemoteError('GitLab responded 403 Forbidden'));
  });

  it('downloads the raw snippet and validates it', async () => {
    const transport = http({ body: JSON.stringify({ extensions: { 'a@b': {}, 'x/../y@z': {} } }) });
    await expect(new GitlabProvider(credentials(TOKEN, SNIPPET), transport).download()).resolves.toEqual({
      extensions: { 'a@b': {} },
    });
    expect(transport.request).toHaveBeenCalledWith({
      method: 'GET',
      url: `https://gitlab.com/api/v4/snippets/${SNIPPET}/raw`,
      headers: { 'PRIVATE-TOKEN': TOKEN },
    });
  });

  it('rejects a download that is not a sync payload', async () => {
    await expect(new GitlabProvider(credentials(TOKEN, SNIPPET), http({ body: '[1,2]' })).download()).rejects.toEqual(
      new ValidationError('payload must be an object'),
    );
  });

  it('fails a download on a non-200 response without leaking the token', async () => {
    const error = await expectNoTokenLeak(
      new GitlabProvider(credentials(TOKEN, SNIPPET), http({ status: 500, statusText: 'Server Error' })).download(),
    );
    expect(error).toEqual(new RemoteError('GitLab responded 500 Server Error'));
  });

  it.each([
    [undefined, SNIPPET],
    [TOKEN, undefined],
  ])('fails when credentials are missing (%s, %s)', async (token, snippet) => {
    const transport = http();
    await expect(new GitlabProvider(credentials(token, snippet), transport).upload({})).rejects.toEqual(
      new RemoteError('missing GitLab credentials'),
    );
    expect(transport.request).not.toHaveBeenCalled();
  });

  it.each(['12/../../users', '12a', '-1'])('refuses an invalid snippet id %j', async (snippet) => {
    const transport = http();
    await expect(new GitlabProvider(credentials(TOKEN, snippet), transport).download()).rejects.toEqual(
      new ValidationError('invalid snippet id'),
    );
    expect(transport.request).not.toHaveBeenCalled();
  });
});
