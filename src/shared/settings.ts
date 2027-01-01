export const SETTINGS_SCHEMA_ID = 'org.gnome.shell.extensions.extensions-sync';

/** Values of the `provider` enum key. */
export enum SyncProviderType {
  GITHUB,
  GITLAB,
  LOCAL,
}

/** Bit positions of the `data-providers` flags key. */
export enum DataProviderType {
  EXTENSIONS,
  KEYBINDINGS,
  TWEAKS,
}

export const isDataProviderEnabled = (flags: number, type: DataProviderType): boolean => (flags & (1 << type)) !== 0;

export const setDataProviderFlag = (flags: number, type: DataProviderType, enabled: boolean): number =>
  enabled ? flags | (1 << type) : flags & ~(1 << type);
