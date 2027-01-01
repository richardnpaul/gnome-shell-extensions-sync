import { vi } from 'vitest';

export const notify = vi.fn();
export const panel = { addToStatusArea: vi.fn() };
export const sessionMode = { isLocked: false };
