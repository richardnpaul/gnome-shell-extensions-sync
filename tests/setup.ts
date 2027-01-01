import { beforeEach, vi } from 'vitest';
import { FakeSubprocess, fakeNameWatches } from './mocks/gio.js';

// GJS logs through `console`; keep test output quiet while still allowing assertions.
beforeEach(() => {
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeNameWatches.clear();
  FakeSubprocess.spawned = [];
  FakeSubprocess.spawnError = null;
});
