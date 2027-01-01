import { vi } from 'vitest';

const GObject = {
  registerClass: vi.fn(<T>(klass: T): T => klass),
};

export default GObject;
