import { vi } from 'vitest';
import { CredentialStorePort } from '../../../src/shared/credentials/credentialStore.js';
import { HttpResponse, HttpTransport } from '../../../src/app/remote/types.js';

export const TOKEN = 'ghp_SuperSecretToken123';

export const credentials = (token?: string, remoteId?: string): CredentialStorePort => ({
  getCredential: vi.fn(),
  setCredential: vi.fn(),
  deleteCredential: vi.fn(),
  getProviderCredentials: vi.fn().mockResolvedValue({ token, remoteId }),
});

export const http = (response: Partial<HttpResponse> = {}): HttpTransport & { request: ReturnType<typeof vi.fn> } => ({
  request: vi.fn().mockResolvedValue({ status: 200, statusText: 'OK', body: '', ...response }),
});

/** Asserts that a rejected promise's error message does not leak the token. */
export const expectNoTokenLeak = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => {
      throw new Error('expected rejection');
    },
    (e: Error) => e,
  );
  expect(String(error)).not.toContain(TOKEN);
  return error;
};
