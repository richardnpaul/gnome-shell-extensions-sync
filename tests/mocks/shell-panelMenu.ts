import { vi } from 'vitest';

export class Button {
  static instances: Button[] = [];
  children: unknown[] = [];
  reactive = true;
  destroyed = false;
  menu = { items: [] as unknown[], addMenuItem: vi.fn((item: unknown) => this.menu.items.push(item)), close: vi.fn() };
  add_child = vi.fn((child: unknown) => this.children.push(child));
  destroy = vi.fn(() => {
    this.destroyed = true;
  });
  constructor(
    public readonly align: number,
    public readonly name: string,
    public readonly dontCreateMenu: boolean,
  ) {
    Button.instances.push(this);
  }
}
