import { CredentialStorePort } from '../../shared/credentials/credentialStore.js';
import { logger } from '../../shared/utils.js';
import { SYNC_SECTIONS, SyncData } from '../data/types.js';
import { ValidationError, isRecord, isValidGistId, parseJson, parseSyncData } from '../validation.js';
import { HttpTransport, RemoteError, RemoteProvider } from './types.js';

const log = logger('github');
const GIST_API_URL = 'https://api.github.com/gists';

export class GithubProvider implements RemoteProvider {
  readonly name = 'GitHub';

  constructor(
    private readonly credentials: CredentialStorePort,
    private readonly http: HttpTransport,
  ) {}

  async upload(data: SyncData): Promise<void> {
    const { url, headers } = await this.endpoint();
    const files: Record<string, { content: string }> = {};
    for (const section of SYNC_SECTIONS) {
      if (data[section] !== undefined) files[section] = { content: JSON.stringify(data[section]) };
    }
    const response = await this.http.request({
      method: 'PATCH',
      url,
      headers,
      body: JSON.stringify({ description: 'Extensions Sync', files }),
    });
    this.checkStatus(response.status, response.statusText);
  }

  async download(): Promise<SyncData> {
    const { url, headers } = await this.endpoint();
    const response = await this.http.request({ method: 'GET', url, headers });
    this.checkStatus(response.status, response.statusText);

    const gist = parseJson(response.body);
    if (!isRecord(gist) || !isRecord(gist.files)) {
      throw new ValidationError('unexpected gist response');
    }
    const payload: Record<string, unknown> = Object.create(null);
    for (const section of SYNC_SECTIONS) {
      if (!Object.hasOwn(gist.files, section)) continue;
      const file = gist.files[section];
      try {
        if (!isRecord(file) || typeof file.content !== 'string') throw new ValidationError('malformed gist file');
        payload[section] = parseJson(file.content);
      } catch (error) {
        // Only our own ValidationError messages reach here: never gist content.
        log.warn(`skipping unreadable gist file ${section}: ${error}`);
      }
    }
    return parseSyncData(payload);
  }

  private async endpoint() {
    const { token, remoteId } = await this.credentials.getProviderCredentials('github');
    if (!token || !remoteId) {
      throw new RemoteError('missing GitHub credentials');
    }
    if (!isValidGistId(remoteId)) {
      throw new ValidationError('invalid gist id');
    }
    return {
      url: `${GIST_API_URL}/${encodeURIComponent(remoteId)}`,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    };
  }

  private checkStatus(status: number, statusText: string): void {
    if (status !== 200) {
      throw new RemoteError(`GitHub responded ${status} ${statusText}`);
    }
  }
}
