import { logger } from '../../shared/utils.js';
import { SettingsDump } from './types.js';

const log = logger('settings');

export interface SettingsStore {
  dump(base: string): string;
  load(base: string, text: string): void;
}

/** Syncs a fixed allow-list of dconf directories (keybindings, tweaks). */
export class SettingsDumpProvider {
  constructor(
    private readonly paths: ReadonlyArray<string>,
    private readonly store: SettingsStore,
  ) {}

  collect(): SettingsDump {
    const dump: SettingsDump = {};
    for (const path of this.paths) {
      try {
        dump[path] = this.store.dump(path);
      } catch (error) {
        log.warn(`cannot read settings under ${path}: ${error}`);
      }
    }
    return dump;
  }

  apply(dump: SettingsDump): void {
    for (const path of this.paths) {
      if (!Object.hasOwn(dump, path)) continue;
      try {
        this.store.load(path, dump[path]);
      } catch (error) {
        log.warn(`cannot apply settings under ${path}: ${error}`);
      }
    }
  }
}
