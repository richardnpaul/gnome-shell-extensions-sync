import { GithubProvider } from '../../../src/app/remote/github.js';
import { GitlabProvider } from '../../../src/app/remote/gitlab.js';
import { createRemoteProvider } from '../../../src/app/remote/index.js';
import { LocalProvider } from '../../../src/app/remote/local.js';
import { RemoteError } from '../../../src/app/remote/types.js';
import { FakeSettings } from '../../mocks/gio.js';
import { credentials, http } from './helpers.js';

const settings = (provider: number, location = '') => {
  const s = new FakeSettings();
  s.values = { provider, 'backup-file-location': location };
  return s as any;
};

describe('createRemoteProvider', () => {
  it('creates the GitHub provider', () => {
    expect(createRemoteProvider(settings(0), credentials(), http())).toBeInstanceOf(GithubProvider);
  });

  it('creates the GitLab provider', () => {
    expect(createRemoteProvider(settings(1), credentials(), http())).toBeInstanceOf(GitlabProvider);
  });

  it('creates the Local provider with the configured location', async () => {
    const provider = createRemoteProvider(settings(2, 'smb://x/y'), credentials(), http());
    expect(provider).toBeInstanceOf(LocalProvider);
    await expect(provider.download()).rejects.toThrow('backup location must be a local file URI');
  });

  it('passes a valid configured location through to the Local provider', async () => {
    const provider = createRemoteProvider(settings(2, 'file:///home/u/backup.json'), credentials(), http());
    await expect(provider.download()).rejects.not.toThrow('backup location must be a local file URI');
  });

  it('refuses an unknown provider value', () => {
    expect(() => createRemoteProvider(settings(7), credentials(), http())).toThrow(
      new RemoteError('unknown sync provider'),
    );
  });

  it('RemoteError has its own name', () => {
    expect(new RemoteError('x').name).toBe('RemoteError');
  });
});
