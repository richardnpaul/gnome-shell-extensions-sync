import { defineConfig } from 'vitest/config';
import path from 'node:path';

const mock = (name) => path.resolve(import.meta.dirname, 'tests/mocks', name);

export default defineConfig({
  resolve: {
    alias: [
      { find: /^gi:\/\/Gio(\?.*)?$/, replacement: mock('gio.ts') },
      { find: /^gi:\/\/GLib(\?.*)?$/, replacement: mock('glib.ts') },
      { find: /^gi:\/\/GObject(\?.*)?$/, replacement: mock('gobject.ts') },
      { find: /^gi:\/\/St(\?.*)?$/, replacement: mock('st.ts') },
      { find: /^gi:\/\/Soup(\?.*)?$/, replacement: mock('soup.ts') },
      { find: /^gi:\/\/Secret(\?.*)?$/, replacement: mock('secret.ts') },
      { find: /^gi:\/\/Adw(\?.*)?$/, replacement: mock('adw.ts') },
      { find: /^gi:\/\/Gtk(\?.*)?$/, replacement: mock('gtk.ts') },
      { find: 'system', replacement: mock('system.ts') },
      { find: 'resource:///org/gnome/shell/ui/main.js', replacement: mock('shell-main.ts') },
      { find: 'resource:///org/gnome/shell/ui/panelMenu.js', replacement: mock('shell-panelMenu.ts') },
      { find: 'resource:///org/gnome/shell/ui/popupMenu.js', replacement: mock('shell-popupMenu.ts') },
      { find: 'resource:///org/gnome/shell/extensions/extension.js', replacement: mock('shell-extension.ts') },
      {
        find: 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js',
        replacement: mock('shell-prefs.ts'),
      },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    restoreMocks: true,
    mockReset: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      thresholds: {
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
    },
  },
});
