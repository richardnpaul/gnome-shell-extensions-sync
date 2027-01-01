import type Gio from 'gi://Gio';
import { CredentialStorePort } from '../../shared/credentials/credentialStore.js';
import { SyncProviderType } from '../../shared/settings.js';
import { GithubProvider } from './github.js';
import { GitlabProvider } from './gitlab.js';
import { LocalProvider } from './local.js';
import { HttpTransport, RemoteError, RemoteProvider } from './types.js';

export const createRemoteProvider = (
  settings: Gio.Settings,
  credentials: CredentialStorePort,
  http: HttpTransport,
): RemoteProvider => {
  switch (settings.get_enum('provider')) {
    case SyncProviderType.GITHUB:
      return new GithubProvider(credentials, http);
    case SyncProviderType.GITLAB:
      return new GitlabProvider(credentials, http);
    case SyncProviderType.LOCAL:
      return new LocalProvider(settings.get_string('backup-file-location'));
    default:
      throw new RemoteError('unknown sync provider');
  }
};
