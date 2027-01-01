/** dconf directory path → settings in `dconf dump` keyfile format. */
export type SettingsDump = Record<string, string>;

/** Extension UUID → that extension's settings dumps. */
export type ExtensionsData = Record<string, SettingsDump>;

/**
 * The synced payload. A section that is absent was not synced and must not be
 * applied (an absent `extensions` section must never uninstall anything).
 */
export interface SyncData {
  extensions?: ExtensionsData;
  keybindings?: SettingsDump;
  tweaks?: SettingsDump;
}

export type SyncSection = keyof SyncData;

export const SYNC_SECTIONS: ReadonlyArray<SyncSection> = ['extensions', 'keybindings', 'tweaks'];
