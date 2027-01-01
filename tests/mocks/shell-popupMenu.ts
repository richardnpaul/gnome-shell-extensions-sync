import { vi } from 'vitest';

export class PopupImageMenuItem {
  private handlers: Array<[string, () => void]> = [];
  constructor(
    public readonly label: string,
    public readonly icon: unknown,
  ) {}
  connect = vi.fn((signal: string, callback: () => void) => {
    this.handlers.push([signal, callback]);
    return this.handlers.length;
  });
  activate(): void {
    for (const [signal, callback] of this.handlers) if (signal === 'activate') callback();
  }
}

export class PopupSeparatorMenuItem {}
