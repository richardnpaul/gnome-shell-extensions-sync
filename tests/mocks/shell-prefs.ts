import { vi } from 'vitest';

export class ExtensionPreferences {
  constructor(public settings: unknown = null) {}
  initTranslations = vi.fn();
  gettext(text: string): string {
    return text;
  }
  getSettings(): unknown {
    return this.settings;
  }
}
