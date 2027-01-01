import { CredentialStorePort } from '../../shared/credentials/credentialStore.js';
import { SyncData } from '../data/types.js';
import { ValidationError, isValidSnippetId, parseJson, parseSyncData } from '../validation.js';
import { HttpTransport, RemoteError, RemoteProvider } from './types.js';

const SNIPPETS_API_URL = 'https://gitlab.com/api/v4/snippets';

export class GitlabProvider implements RemoteProvider {
  readonly name = 'GitLab';

  constructor(
    private readonly credentials: CredentialStorePort,
    private readonly http: HttpTransport,
  ) {}

  async upload(data: SyncData): Promise<void> {
    const { url, headers } = await this.endpoint();
    const response = await this.http.request({
      method: 'PUT',
      url,
      headers,
      body: JSON.stringify({ title: 'Extensions Sync', content: JSON.stringify(data) }),
    });
    this.checkStatus(response.status, response.statusText);
  }

  async download(): Promise<SyncData> {
    const { url, headers } = await this.endpoint();
    const response = await this.http.request({ method: 'GET', url: `${url}/raw`, headers });
    this.checkStatus(response.status, response.statusText);
    return parseSyncData(parseJson(response.body));
  }

  private async endpoint() {
    const { token, remoteId } = await this.credentials.getProviderCredentials('gitlab');
    if (!token || !remoteId) {
      throw new RemoteError('missing GitLab credentials');
    }
    if (!isValidSnippetId(remoteId)) {
      throw new ValidationError('invalid snippet id');
    }
    return {
      url: `${SNIPPETS_API_URL}/${encodeURIComponent(remoteId)}`,
      headers: { 'PRIVATE-TOKEN': token },
    };
  }

  private checkStatus(status: number, statusText: string): void {
    if (status !== 200) {
      throw new RemoteError(`GitLab responded ${status} ${statusText}`);
    }
  }
}
