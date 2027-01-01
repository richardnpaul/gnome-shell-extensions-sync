---
name: gnome-shell-extension-best-practices
description: Best practices for developing modern GNOME Shell extensions (GNOME 45+) in GJS and TypeScript, covering ESM architecture, paired lifecycle management, memory leak prevention, GObject signal handling, native D-Bus IPC, and process separation.
---

# GNOME Shell Extension Best Practices

This skill guides development, refactoring, and code review for modern GNOME Shell extensions (GNOME 45+). It embodies architectural patterns and engineering standards from the official GNOME JavaScript documentation (`gjs.guide`), community review guidelines, and production best practices.

---

## 1. Modern ESM Architecture (GNOME 45+)

Modern GNOME Shell extensions run as native ECMAScript Modules (ESM) with separate entry points for the Shell compositor and Preferences processes.

### Entry Point Separation

- **Shell Process (`extension.js`)**: Runs directly inside the `gnome-shell` compositor process.
  - Subclasses `Extension` from `resource:///org/gnome/shell/extensions/extension.js`.
  - Allowed imports: `St`, `Clutter`, `Meta`, `Shell`, `Gio`, `GLib`, `GObject`.
  - **Strictly Prohibited**: `Gtk`, `Gdk`, `Adw`. Importing GTK in the shell process causes symbol collisions, compositor instability, and instant rejection.
- **Preferences Process (`prefs.js`)**: Runs in an independent, sandboxed GTK4 application process (`gnome-extensions prefs <uuid>`).
  - Subclasses `ExtensionPreferences` from `resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js`.
  - Allowed imports: `Gtk`, `Gdk`, `Adw`, `Gio`, `GLib`, `GObject`.
  - **Strictly Prohibited**: `Clutter`, `Meta`, `St`, `Shell`. Shell compositor libraries cannot run in a GTK client.

### Modular Architecture Over Monoliths

Do not place all extension functionality in a single large file, and do not bundle the build into one file: EGO reviewers ask for readable, per-module output (`tsc` emits one `.js` per `.ts`). Keep the logic out of the Shell process entirely: put it in a separate app that the extension talks to over D-Bus.

```
src/
├── extension.ts   # Extension subclass: lifecycle orchestration only
├── prefs.ts       # ExtensionPreferences subclass (GTK4/Adw process)
├── shell/         # Shell-process UI and the D-Bus client (St, PanelMenu, Main)
├── app/           # Separate GJS process (Gio.Application): all sync logic
└── shared/        # Constants and helpers safe to import from any process
```

### Three Processes, Three Library Sets

| Process     | Entry                    | May import                                    | Must not import                                              |
| ----------- | ------------------------ | --------------------------------------------- | ------------------------------------------------------------ |
| Shell       | `extension.js`, `shell/` | `St`, `Clutter`, Shell `resource:///` modules | `Gtk`, `Adw`, `Soup`, `Secret`, `app/`                       |
| Preferences | `prefs.js`               | `Gtk`, `Adw`                                  | `St`, `Clutter`, `Meta`, `Shell`, `app/`, `shell/`           |
| App         | `app/main.js`            | `Gio`, `GLib`, `Soup`, `Secret`               | `St`, `Gtk`, `Adw`, any `resource:///org/gnome/shell` module |

The extension starts the app in `enable()` with a literal argv: ``Gio.Subprocess.new(['gjs', '-m', `${path}/app/main.js`], Gio.SubprocessFlags.NONE)``. It is a unique `Gio.Application`, so a second copy only activates the running one and exits. The two talk only over D-Bus. `disable()` calls the app's `Quit` method, and the app finishes any running sync before it exits. The app also quits if `org.gnome.Shell` disappears, so it cannot be orphaned. It exports its object in `vfunc_dbus_register`, so the interface exists before the bus name is owned, and `app/main.js` starts with `#!@GJS@ -m`. shexli follows a spawned `gjs -m` module, so `app/` counts as reachable (EGO-P-007).

---

## 2. Paired Lifecycle Management & Leak Prevention

Extensions are loaded dynamically and may be enabled and disabled repeatedly during a user session (e.g., screen lock, extension toggling, session mode transitions).

### The Golden Lifecycle Rule

1. **`constructor()`**: Initialization **MUST** be restricted to static configuration and immutable constants. Never instantiate GObjects, create UI elements, connect signals, add timers, or touch GNOME Shell during construction.
2. **`enable()`**: Instantiate all components, attach UI to the panel or overview, register signal listeners, add mainloop sources, and export D-Bus objects.
3. **`disable()`**: Completely tear down everything created in `enable()`. The desktop state after `disable()` must be byte-for-byte identical to the state before `enable()`.

### Paired Setup and Teardown

Every stateful action in `enable()` **MUST** have an explicit, matching teardown action in `disable()`:

| Action in `enable()`              | Matching Action in `disable()` |
| :-------------------------------- | :----------------------------- |
| `obj.connect('signal', id)`       | `obj.disconnect(id)`           |
| `GLib.timeout_add(...)`           | `GLib.Source.remove(id)`       |
| `container.add_child(widget)`     | `widget.destroy()`             |
| `Main.panel.addToStatusArea(...)` | `button.destroy()`             |
| `DBusExportedObject.export(...)`  | `dbus.unexport()`              |
| `cache.set(key, val)`             | `cache.clear()`                |
| `Cairo.Context` creation          | `cr.$dispose()`                |

### Signal ID Management

Never fire signal connections without tracking the returned handler ID:

```typescript
// ❌ WRONG: Leaked signal handler on disable
settings.connect('changed::my-setting', () => this.updateState());

// ✅ CORRECT: Explicit handler ID tracking and disconnect
class MyComponent {
  private settingsSignalId?: number;

  enable() {
    this.settingsSignalId = this.settings.connect('changed::my-setting', () => this.updateState());
  }

  disable() {
    if (this.settingsSignalId !== undefined) {
      this.settings.disconnect(this.settingsSignalId);
      this.settingsSignalId = undefined;
    }
  }
}
```

### Mainloop Timers & Sources

Never rely on timer callbacks returning `false` or `GLib.SOURCE_REMOVE` for lifecycle safety. If the extension is disabled while a timer is pending, the timer will execute against destroyed objects unless explicitly removed:

```typescript
// ❌ WRONG: Untracked timer leaks if extension is disabled before it fires
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
  this.refresh();
  return GLib.SOURCE_REMOVE;
});

// ✅ CORRECT: Tracked timer source ID removed on disable
class TimerManager {
  private timerId?: number;

  start() {
    this.timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
      this.timerId = undefined;
      this.refresh();
      return GLib.SOURCE_REMOVE;
    });
  }

  destroy() {
    if (this.timerId !== undefined) {
      GLib.Source.remove(this.timerId);
      this.timerId = undefined;
    }
  }
}
```

---

## 3. Native D-Bus Communication vs. CLI Subprocesses

Extensions are in-process plugins to the desktop environment. Spawning CLI utilities to interact with desktop services is slow, brittle, resource-intensive, and prohibited under GNOME review guidelines.

### Avoid CLI Spawning for Desktop Functions

- **Never** execute `gnome-extensions list/enable/disable/prefs` via shell subprocesses.
- **Never** execute `gsettings get/set` or `dconf read/write` via CLI.
- **Never** spawn `bash -c` to execute single commands or desktop scripts.

### Native D-Bus Communication

Use native GJS `Gio.DBus.session` calls to interact with desktop services:

```typescript
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// Calling org.gnome.Shell.Extensions natively over D-Bus
async function listExtensionsViaDBus(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    Gio.DBus.session.call(
      'org.gnome.Shell.Extensions',
      '/org/gnome/Shell/Extensions',
      'org.gnome.Shell.Extensions',
      'ListExtensions',
      null,
      null,
      Gio.DBusCallFlags.NONE,
      -1,
      null,
      (connection, res) => {
        try {
          const reply = connection.call_finish(res)!;
          const [dict] = reply.deep_unpack() as [Record<string, { type: GLib.Variant }>];
          // type 2 corresponds to ExtensionType.PER_USER
          const userUuids = Object.keys(dict).filter((uuid) => dict[uuid].type.deep_unpack() === 2);
          resolve(userUuids);
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}
```

### No Shell Commands or CLI Tools (This Project)

The only process this project starts is its own bundled GJS app (see section 1). Nothing runs a shell or a CLI tool: no `bash -c`, `GLib.spawn_command_line_*`, `Util.spawn*` or `trySpawn*`. Use the native APIs instead: GSettings and `GLib.KeyFile` in place of `dconf dump/load`, the Shell `org.gnome.Shell.Extensions` D-Bus API in place of `gnome-extensions`, and `Gio.File` in place of `unzip`/`cp`. `npm run check:architecture` (Gate 6) enforces this, and allows exactly one literal `gjs -m <ext>/app/main.js` launch.

When a process really must be started, pass an argv array and never `bash -c`:

```typescript
// ❌ WRONG: Vulnerable to shell injection
GLib.spawn_command_line_async(`external-tool --arg "${userInput}"`);

// ✅ LESS WRONG: argv array, no shell interpretation
const proc = Gio.Subprocess.new(['external-tool', '--arg', userInput], Gio.SubprocessFlags.STDOUT_PIPE);
```

---

## 4. Defensive Coding & Anti-Patterns

### Avoid Redundant Runtime Type Checks

In GNOME 45+, platform APIs guarantee standard extension interfaces. Avoid defensive typing smells that check for core methods:

```typescript
// ❌ WRONG: Redundant check and unnecessary CLI fallback
if (ext && typeof ext.openPreferences === 'function') {
  ext.openPreferences();
} else {
  execute(`gnome-extensions prefs "${uuid}"`);
}

// ✅ CORRECT: Clean, direct invocation
ext?.openPreferences();
```

### Clean Error Handling (No Empty `try-catch`)

Do not wrap standard, non-throwing methods in empty or defensive `try-catch` blocks:

```typescript
// ❌ WRONG: Silent swallow of errors or defensive wrapping of non-throwing APIs
try {
  GLib.Source.remove(this.sourceId);
} catch (e) {}

// ✅ CORRECT: Explicit state verification
if (this.sourceId !== undefined) {
  GLib.Source.remove(this.sourceId);
  this.sourceId = undefined;
}
```

### Desktop UI Consistency

- **Icons**: Use GNOME standard symbolic icon names from the system icon theme (`system-search-symbolic`, `preferences-system-symbolic`) rather than hardcoded emojis or raw raster images.
- **Log Hygiene**: Avoid flooding the system journal (`journalctl /usr/bin/gnome-shell`). Use namespaced loggers:

  ```typescript
  const logDebug = (msg: string) => log(`[my-extension] ${msg}`);
  ```

---

## 5. Development Checklist for GNOME Shell Extensions

- [ ] Does `extension.js` contain zero imports from `Gtk`, `Gdk`, or `Adw`?
- [ ] Does `prefs.js` contain zero imports from `Clutter`, `Meta`, `St`, or `Shell`?
- [ ] Is `constructor()` completely side-effect free?
- [ ] Does `enable()` construct, and does `disable()` fully destroy all widgets, signals, and sources?
- [ ] Are all signal handler IDs tracked and disconnected in `disable()`?
- [ ] Are all `timeout_add` / `idle_add` sources tracked and removed in `disable()`?
- [ ] Are all desktop state interactions performed via D-Bus / GSettings rather than CLI subprocesses?
- [ ] Is the only spawn the literal `gjs -m <ext>/app/main.js` launch, with no shell commands or CLI tools anywhere?
- [ ] Does the app quit cleanly on `disable()` (D-Bus `Quit`), and can it never outlive GNOME Shell?
- [ ] Is the build per-file (`tsc`, no bundler), with relative imports ending in `.js`?
- [ ] Does all non-UI logic live in the `app/` process rather than in `extension.js`?
- [ ] Is all remote or file input (gists, snippets, backup files) validated against allow-lists and size limits before use?
