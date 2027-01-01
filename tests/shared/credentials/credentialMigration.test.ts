import { CredentialMigrator } from '../../../src/shared/credentials/credentialMigration.js';
import { CredentialStorePort, CredentialType } from '../../../src/shared/credentials/credentialStore.js';

const makeStore = (): CredentialStorePort => ({
  getCredential: vi.fn(),
  setCredential: vi.fn().mockResolvedValue(undefined),
  deleteCredential: vi.fn(),
  getProviderCredentials: vi.fn(),
});

const makeSettings = (values: Record<string, string>) => ({
  get_string: vi.fn((key: string) => values[key] ?? ''),
  reset: vi.fn(),
});

describe('CredentialMigrator', () => {
  it('moves every legacy key into the credential store and resets it', async () => {
    const settings = makeSettings({
      'github-user-token': ' gh-token ',
      'github-gist-id': 'gist',
      'gitlab-user-token': 'gl-token',
      'gitlab-snippet-id': '42',
    });
    const store = makeStore();
    await new CredentialMigrator(settings as any, store).migrate();

    expect(store.setCredential).toHaveBeenNthCalledWith(1, 'github', CredentialType.TOKEN, 'gh-token');
    expect(store.setCredential).toHaveBeenNthCalledWith(2, 'github', CredentialType.REMOTE_ID, 'gist');
    expect(store.setCredential).toHaveBeenNthCalledWith(3, 'gitlab', CredentialType.TOKEN, 'gl-token');
    expect(store.setCredential).toHaveBeenNthCalledWith(4, 'gitlab', CredentialType.REMOTE_ID, '42');
    expect(settings.reset.mock.calls).toEqual([
      ['github-user-token'],
      ['github-gist-id'],
      ['gitlab-user-token'],
      ['gitlab-snippet-id'],
    ]);
  });

  it('skips empty and whitespace-only legacy values', async () => {
    const settings = makeSettings({ 'github-user-token': '   ' });
    const store = makeStore();
    await new CredentialMigrator(settings as any, store).migrate();
    expect(store.setCredential).not.toHaveBeenCalled();
    expect(settings.reset).not.toHaveBeenCalled();
  });

  it('keeps the legacy value and continues when the store fails, without logging the secret', async () => {
    const settings = makeSettings({ 'github-user-token': 'super-secret', 'gitlab-user-token': 'other' });
    const store = makeStore();
    vi.mocked(store.setCredential).mockRejectedValueOnce(new Error('keyring locked')).mockResolvedValueOnce(undefined);
    await new CredentialMigrator(settings as any, store).migrate();

    expect(settings.reset).toHaveBeenCalledTimes(1);
    expect(settings.reset).toHaveBeenCalledWith('gitlab-user-token');
    expect(console.warn).toHaveBeenCalledWith(
      '[extensions-sync] [credentials] failed to migrate github-user-token: Error: keyring locked',
    );
    const logged = vi.mocked(console.warn).mock.calls.flat().join(' ');
    expect(logged).not.toContain('super-secret');
  });

  it('logs migrated keys without their values', async () => {
    const settings = makeSettings({ 'github-user-token': 'super-secret' });
    await new CredentialMigrator(settings as any, makeStore()).migrate();
    expect(console.debug).toHaveBeenCalledWith('[extensions-sync] [credentials] migrated github-user-token');
    const logged = vi.mocked(console.debug).mock.calls.flat().join(' ');
    expect(logged).not.toContain('super-secret');
  });
});
