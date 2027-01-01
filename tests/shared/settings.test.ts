import {
  DataProviderType,
  SETTINGS_SCHEMA_ID,
  SyncProviderType,
  isDataProviderEnabled,
  setDataProviderFlag,
} from '../../src/shared/settings.js';

describe('shared/settings', () => {
  it('exposes the schema id and enum values matching the gschema', () => {
    expect(SETTINGS_SCHEMA_ID).toBe('org.gnome.shell.extensions.extensions-sync');
    expect([SyncProviderType.GITHUB, SyncProviderType.GITLAB, SyncProviderType.LOCAL]).toEqual([0, 1, 2]);
    expect([DataProviderType.EXTENSIONS, DataProviderType.KEYBINDINGS, DataProviderType.TWEAKS]).toEqual([0, 1, 2]);
  });

  it.each([
    [0b000, DataProviderType.EXTENSIONS, false],
    [0b001, DataProviderType.EXTENSIONS, true],
    [0b010, DataProviderType.KEYBINDINGS, true],
    [0b101, DataProviderType.KEYBINDINGS, false],
    [0b100, DataProviderType.TWEAKS, true],
    [0b011, DataProviderType.TWEAKS, false],
  ])('isDataProviderEnabled(%i, %i) is %s', (flags, type, expected) => {
    expect(isDataProviderEnabled(flags, type)).toBe(expected);
  });

  it('sets and clears individual provider flags', () => {
    expect(setDataProviderFlag(0b000, DataProviderType.KEYBINDINGS, true)).toBe(0b010);
    expect(setDataProviderFlag(0b010, DataProviderType.KEYBINDINGS, true)).toBe(0b010);
    expect(setDataProviderFlag(0b111, DataProviderType.KEYBINDINGS, false)).toBe(0b101);
    expect(setDataProviderFlag(0b101, DataProviderType.KEYBINDINGS, false)).toBe(0b101);
  });
});
