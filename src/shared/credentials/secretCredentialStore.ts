import Secret from 'gi://Secret';
import { CredentialStorePort, CredentialType, ProviderCredentials } from './credentialStore.js';

const SCHEMA_NAME = 'org.gnome.shell.extensions.extensions-sync.Credentials';

export class SecretCredentialStore implements CredentialStorePort {
  private readonly schema: Secret.Schema;

  constructor(schema?: Secret.Schema) {
    this.schema =
      schema ??
      Secret.Schema.new(SCHEMA_NAME, Secret.SchemaFlags.NONE, {
        provider: Secret.SchemaAttributeType.STRING,
        type: Secret.SchemaAttributeType.STRING,
      });
  }

  getCredential(provider: string, type: CredentialType): Promise<string | null> {
    return new Promise((resolve, reject) => {
      Secret.password_lookup(this.schema, { provider, type }, null, (_source, result) => {
        try {
          resolve(Secret.password_lookup_finish(result));
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  setCredential(provider: string, type: CredentialType, secret: string): Promise<void> {
    const label = `Extensions Sync: ${provider} (${type})`;
    return new Promise((resolve, reject) => {
      Secret.password_store(
        this.schema,
        { provider, type },
        Secret.COLLECTION_DEFAULT,
        label,
        secret,
        null,
        (_source, result) => {
          try {
            Secret.password_store_finish(result);
            resolve();
          } catch (error) {
            reject(error);
          }
        },
      );
    });
  }

  deleteCredential(provider: string, type: CredentialType): Promise<void> {
    return new Promise((resolve, reject) => {
      Secret.password_clear(this.schema, { provider, type }, null, (_source, result) => {
        try {
          Secret.password_clear_finish(result);
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  async getProviderCredentials(provider: string): Promise<ProviderCredentials> {
    const [token, remoteId] = await Promise.all([
      this.getCredential(provider, CredentialType.TOKEN),
      this.getCredential(provider, CredentialType.REMOTE_ID),
    ]);
    return { token: token ?? undefined, remoteId: remoteId ?? undefined };
  }
}
