import { vi } from 'vitest';
import { FakeSettings } from './gio.js';

export const gettext = vi.fn((text: string) => `T(${text})`);

export class Extension {
  metadata: Record<string, unknown>;
  path: string;
  uuid: string;
  settings = new FakeSettings();
  getSettings = vi.fn(() => this.settings);
  openPreferences = vi.fn();
  initTranslations = vi.fn();

  constructor(metadata: Record<string, unknown>) {
    this.metadata = metadata;
    this.path = metadata.path as string;
    this.uuid = metadata.uuid as string;
  }
}
