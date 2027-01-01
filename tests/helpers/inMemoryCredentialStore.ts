import {
  CredentialStorePort,
  CredentialType,
  ProviderCredentials,
} from '../../src/shared/credentials/credentialStore.js';

export class InMemoryCredentialStore implements CredentialStorePort {
  private values = new Map<string, string>();

  async getCredential(provider: string, type: CredentialType): Promise<string | null> {
    return this.values.get(`${provider}:${type}`) ?? null;
  }

  async setCredential(provider: string, type: CredentialType, secret: string): Promise<void> {
    this.values.set(`${provider}:${type}`, secret);
  }

  async deleteCredential(provider: string, type: CredentialType): Promise<void> {
    this.values.delete(`${provider}:${type}`);
  }

  async getProviderCredentials(provider: string): Promise<ProviderCredentials> {
    return {
      token: (await this.getCredential(provider, CredentialType.TOKEN)) ?? undefined,
      remoteId: (await this.getCredential(provider, CredentialType.REMOTE_ID)) ?? undefined,
    };
  }
}
