import Secret from 'gi://Secret';
import { CredentialType } from '../../../src/shared/credentials/credentialStore.js';
import { SecretCredentialStore } from '../../../src/shared/credentials/secretCredentialStore.js';

const secret = vi.mocked(Secret as any);

describe('SecretCredentialStore', () => {
  it('creates the default schema keyed by provider and type', () => {
    const store = new SecretCredentialStore();
    expect(store).toBeDefined();
    expect(secret.Schema.new).toHaveBeenCalledWith('org.gnome.shell.extensions.extensions-sync.Credentials', 0, {
      provider: 0,
      type: 0,
    });
  });

  it('uses an injected schema', async () => {
    const schema = { injected: true };
    secret.password_lookup.mockImplementation((s: unknown, _a: unknown, _c: unknown, cb: any) => cb(null, s));
    secret.password_lookup_finish.mockImplementation((s: unknown) => (s === schema ? 'yes' : 'no'));
    await expect(new SecretCredentialStore(schema).getCredential('github', CredentialType.TOKEN)).resolves.toBe('yes');
  });

  it('looks up a credential', async () => {
    secret.password_lookup.mockImplementation((_s: unknown, attrs: any, cancellable: unknown, cb: any) => {
      expect(attrs).toEqual({ provider: 'github', type: 'token' });
      expect(cancellable).toBeNull();
      cb(null, 'result');
    });
    secret.password_lookup_finish.mockImplementation((r: unknown) => (r === 'result' ? 'secret' : null));
    await expect(new SecretCredentialStore({}).getCredential('github', CredentialType.TOKEN)).resolves.toBe('secret');
  });

  it('rejects when a lookup fails', async () => {
    secret.password_lookup.mockImplementation((_s: unknown, _a: unknown, _c: unknown, cb: any) => cb(null, 'r'));
    secret.password_lookup_finish.mockImplementation(() => {
      throw new Error('locked');
    });
    await expect(new SecretCredentialStore({}).getCredential('github', CredentialType.TOKEN)).rejects.toThrow('locked');
  });

  it('stores a credential in the default collection with a label', async () => {
    secret.password_store.mockImplementation(
      (_s: unknown, attrs: any, collection: unknown, label: unknown, value: unknown, c: unknown, cb: any) => {
        expect(attrs).toEqual({ provider: 'gitlab', type: 'remote_id' });
        expect(collection).toBe('default');
        expect(label).toBe('Extensions Sync: gitlab (remote_id)');
        expect(value).toBe('123');
        expect(c).toBeNull();
        cb(null, 'stored');
      },
    );
    await new SecretCredentialStore({}).setCredential('gitlab', CredentialType.REMOTE_ID, '123');
    expect(secret.password_store_finish).toHaveBeenCalledWith('stored');
  });

  it('rejects when storing fails', async () => {
    secret.password_store.mockImplementation((...args: any[]) => args[6](null, 'r'));
    secret.password_store_finish.mockImplementation(() => {
      throw new Error('denied');
    });
    await expect(new SecretCredentialStore({}).setCredential('github', CredentialType.TOKEN, 'x')).rejects.toThrow(
      'denied',
    );
  });

  it('clears a credential', async () => {
    secret.password_clear.mockImplementation((_s: unknown, attrs: any, c: unknown, cb: any) => {
      expect(attrs).toEqual({ provider: 'github', type: 'token' });
      expect(c).toBeNull();
      cb(null, 'cleared');
    });
    await new SecretCredentialStore({}).deleteCredential('github', CredentialType.TOKEN);
    expect(secret.password_clear_finish).toHaveBeenCalledWith('cleared');
  });

  it('rejects when clearing fails', async () => {
    secret.password_clear.mockImplementation((_s: unknown, _a: unknown, _c: unknown, cb: any) => cb(null, 'r'));
    secret.password_clear_finish.mockImplementation(() => {
      throw new Error('nope');
    });
    await expect(new SecretCredentialStore({}).deleteCredential('github', CredentialType.TOKEN)).rejects.toThrow(
      'nope',
    );
  });

  it('returns both provider credentials, mapping missing values to undefined', async () => {
    secret.password_lookup.mockImplementation((_s: unknown, attrs: any, _c: unknown, cb: any) => cb(null, attrs.type));
    secret.password_lookup_finish.mockImplementation((type: string) => (type === 'token' ? 'tok' : null));
    await expect(new SecretCredentialStore({}).getProviderCredentials('github')).resolves.toEqual({
      token: 'tok',
      remoteId: undefined,
    });
  });

  it('returns the remote id when present', async () => {
    secret.password_lookup.mockImplementation((_s: unknown, attrs: any, _c: unknown, cb: any) => cb(null, attrs.type));
    secret.password_lookup_finish.mockImplementation((type: string) => (type === 'remote_id' ? 'gist' : null));
    await expect(new SecretCredentialStore({}).getProviderCredentials('github')).resolves.toEqual({
      token: undefined,
      remoteId: 'gist',
    });
  });
});
