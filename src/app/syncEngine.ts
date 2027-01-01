import { logger } from '../shared/utils.js';
import { SyncData } from './data/types.js';
import { RemoteProvider } from './remote/types.js';

const log = logger('engine');

export interface SyncEngineDependencies {
  /** Resolves once start-up work (credential migration) has finished. */
  ready(): Promise<void>;
  createRemote(): RemoteProvider;
  data: { collect(): Promise<SyncData>; apply(data: SyncData): Promise<void> };
}

export class SyncEngine {
  constructor(private readonly deps: SyncEngineDependencies) {}

  async save(): Promise<void> {
    await this.deps.ready();
    const remote = this.deps.createRemote();
    await remote.upload(await this.deps.data.collect());
    log.debug(`saved settings to ${remote.name}`);
  }

  async read(): Promise<void> {
    await this.deps.ready();
    const remote = this.deps.createRemote();
    await this.deps.data.apply(await remote.download());
    log.debug(`applied settings from ${remote.name}`);
  }
}
