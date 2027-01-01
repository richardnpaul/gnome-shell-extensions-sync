import type Gio from 'gi://Gio';
import { DataProviderType, isDataProviderEnabled } from '../../shared/settings.js';
import { ExtensionsData, SettingsDump, SyncData } from './types.js';

export interface DataProviders {
  extensions: { collect(): Promise<ExtensionsData>; apply(data: ExtensionsData): Promise<void> };
  keybindings: { collect(): SettingsDump; apply(data: SettingsDump): void };
  tweaks: { collect(): SettingsDump; apply(data: SettingsDump): void };
}

/** Collects and applies the sections enabled in the `data-providers` setting. */
export class DataRegistry {
  constructor(
    private readonly settings: Gio.Settings,
    private readonly providers: DataProviders,
  ) {}

  async collect(): Promise<SyncData> {
    const data: SyncData = {};
    if (this.enabled(DataProviderType.EXTENSIONS)) data.extensions = await this.providers.extensions.collect();
    if (this.enabled(DataProviderType.KEYBINDINGS)) data.keybindings = this.providers.keybindings.collect();
    if (this.enabled(DataProviderType.TWEAKS)) data.tweaks = this.providers.tweaks.collect();
    return data;
  }

  /** Applies enabled sections. A section absent from the data is never applied. */
  async apply(data: SyncData): Promise<void> {
    if (data.extensions && this.enabled(DataProviderType.EXTENSIONS)) {
      await this.providers.extensions.apply(data.extensions);
    }
    if (data.keybindings && this.enabled(DataProviderType.KEYBINDINGS)) {
      this.providers.keybindings.apply(data.keybindings);
    }
    if (data.tweaks && this.enabled(DataProviderType.TWEAKS)) {
      this.providers.tweaks.apply(data.tweaks);
    }
  }

  private enabled(type: DataProviderType): boolean {
    return isDataProviderEnabled(this.settings.get_flags('data-providers'), type);
  }
}
