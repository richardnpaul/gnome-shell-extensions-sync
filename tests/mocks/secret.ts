import { vi } from 'vitest';

const Secret = {
  Schema: { new: vi.fn((name: string, flags: number, attributes: unknown) => ({ name, flags, attributes })) },
  SchemaFlags: { NONE: 0 },
  SchemaAttributeType: { STRING: 0 },
  COLLECTION_DEFAULT: 'default',
  password_lookup: vi.fn(),
  password_lookup_finish: vi.fn(),
  password_store: vi.fn(),
  password_store_finish: vi.fn(),
  password_clear: vi.fn(),
  password_clear_finish: vi.fn(),
};

export default Secret;
