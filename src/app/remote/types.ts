import { SyncData } from '../data/types.js';

export interface RemoteProvider {
  /** Provider name for logs. User-facing names are built by the extension. */
  readonly name: string;
  upload(data: SyncData): Promise<void>;
  download(): Promise<SyncData>;
}

export class RemoteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteError';
  }
}

export interface HttpRequest {
  method: 'GET' | 'PATCH' | 'PUT';
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  body: string;
}

export interface HttpTransport {
  request(request: HttpRequest): Promise<HttpResponse>;
}
