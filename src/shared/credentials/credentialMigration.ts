import type Gio from 'gi://Gio';
import { logger } from '../utils.js';
import { CredentialStorePort, CredentialType } from './credentialStore.js';

const log = logger('credentials');

const LEGACY_KEYS: ReadonlyArray<{ key: string; provider: string; type: CredentialType }> = [
  { key: 'github-user-token', provider: 'github', type: CredentialType.TOKEN },
  { key: 'github-gist-id', provider: 'github', type: CredentialType.REMOTE_ID },
  { key: 'gitlab-user-token', provider: 'gitlab', type: CredentialType.TOKEN },
  { key: 'gitlab-snippet-id', provider: 'gitlab', type: CredentialType.REMOTE_ID },
];

type LegacySettings = Pick<Gio.Settings, 'get_string' | 'reset'>;

/**
 * Moves credentials that older versions stored in plain-text GSettings keys
 * into the keyring, then clears the plain-text copy. Values are never logged.
 */
export class CredentialMigrator {
  constructor(
    private readonly settings: LegacySettings,
    private readonly store: CredentialStorePort,
  ) {}

  async migrate(): Promise<void> {
    for (const { key, provider, type } of LEGACY_KEYS) {
      const value = this.settings.get_string(key).trim();
      if (!value) continue;
      try {
        await this.store.setCredential(provider, type, value);
        this.settings.reset(key);
        log.debug(`migrated ${key}`);
      } catch (error) {
        log.warn(`failed to migrate ${key}: ${error}`);
      }
    }
  }
}
