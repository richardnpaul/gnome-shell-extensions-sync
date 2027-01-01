# Architecture

Extensions Sync is split across three processes. The GNOME Shell extension only draws the panel menu and shows notifications. A separate app does all the sync work, and the extension talks to it over D-Bus. The only process the package ever starts is that app, run with `gjs -m`. There are no shell commands and no command-line tools.

The reasons for this split, and the security review behind it, are in [plans/ego-review-remediation.md](plans/ego-review-remediation.md).

## Processes

```mermaid
flowchart LR
    subgraph Shell["gnome-shell process"]
        EXT["extension.js"]
        MENU["shell/statusMenu.js"]
        NOTE["shell/notifier.js"]
        CLIENT["shell/syncClient.js"]
        LAUNCH["shell/appLauncher.js"]
    end
    subgraph Prefs["preferences process (GTK 4)"]
        PREFS["prefs.js"]
    end
    subgraph App["app process (gjs -m app/main.js)"]
        MAIN["app/main.js"]
        SVC["app/syncService.js"]
        ENGINE["app/syncEngine.js"]
        REMOTE["app/remote/*"]
        DATA["app/data/*"]
    end
    BUS[["session bus"]]
    SHELLAPI[["org.gnome.Shell.Extensions"]]
    KEYRING[("GNOME Keyring")]

    EXT --> MENU & NOTE & CLIENT & LAUNCH
    LAUNCH -- "spawns, then Quit over D-Bus" --> MAIN
    CLIENT -- "Save / Read, Busy, OperationFinished" --> BUS
    BUS <--> SVC
    MAIN --> SVC --> ENGINE --> REMOTE & DATA
    DATA -- "install / uninstall" --> SHELLAPI
    PREFS -- "store tokens" --> KEYRING
    REMOTE -- "read tokens" --> KEYRING
```

| Process     | Code                     | Imports allowed                               | Never imports                                                 |
| :---------- | :----------------------- | :-------------------------------------------- | :------------------------------------------------------------ |
| Shell       | `extension.js`, `shell/` | `St`, Shell `resource:///` modules, `shared/` | `Gtk`, `Adw`, `Soup`, `Secret`, `app/`, `shared/credentials/` |
| Preferences | `prefs.js`               | `Gtk`, `Adw`, `shared/`                       | `St`, `Clutter`, `Meta`, `Shell`, `app/`, `shell/`            |
| App         | `app/`                   | `Gio`, `GLib`, `Soup`, `Secret`, `shared/`    | `St`, `Gtk`, `Adw`, any Shell `resource:///` module           |

`npm run check:architecture` enforces these boundaries. It also enforces the absence of subprocess calls and the one-file-per-module build.

## Build

`tsc` compiles each `src/**/*.ts` file to one `dist/**/*.js` file with the same path. There is no bundler. Relative imports end in `.js`, so the output runs in GJS as-is. `scripts/copy-resources.mjs` copies `metadata.json`, the icons and the schemas, and `npm run build:package` zips `dist/`.

## Starting the App

The extension starts the app as a separate GJS process and talks to it only over D-Bus. This follows the review guidelines' rules for scripts: the script is GJS, there are no binaries, and the process "MUST be spawned carefully and exit cleanly".

1. In `enable()`, `AppLauncher` spawns the app with a literal argv and no shell:

   ```js
   Gio.Subprocess.new(['gjs', '-m', `${this.extensionPath}/app/main.js`], Gio.SubprocessFlags.NONE);
   ```

   `app/main.js` starts with `#!@GJS@ -m`, as the review guidelines ask for standalone GJS scripts. Starting the app this way also lets shexli see that the `app/` modules are used (rule EGO-P-007).

2. `SyncApplication` is a unique `Gio.Application`. If a copy is already running, the new process only activates it and exits. `AppLauncher.start()` resolves once the app owns its bus name, and rejects if the process exits while the name has no owner. The app exports its D-Bus object in `vfunc_dbus_register`, before it owns the name, so a client that sees the name always finds the interface.
3. The app holds itself and keeps running while the extension is enabled. If it is not running when the user starts a sync (for example after a crash), the extension starts it again first.
4. In `disable()` the extension calls the app's `Quit` method. The app finishes any sync in progress, then exits. If the app has not registered on the bus yet, the extension kills it instead.
5. The app also quits when the `org.gnome.Shell` bus name disappears after being seen, so it cannot outlive GNOME Shell.

## D-Bus Interface

- **Bus name, object path and interface**: `org.gnome.Shell.Extensions.ExtensionsSync` at `/org/gnome/Shell/Extensions/ExtensionsSync`.
- **Methods**: `Save` and `Read` take no arguments and return at once. A second call while one is running, or any call after `Quit`, fails with `org.gnome.Shell.Extensions.ExtensionsSync.Error.Busy`. `Quit` asks the app to exit once it is idle.
- **Property**: `Busy` (`b`).
- **Signal**: `OperationFinished(s operation, s result)`, where `operation` is `save` or `read` and `result` is `success` or `failure`.

The extension accepts only those enumerated values and builds all notification text itself. No argument, property or signal carries tokens, file contents or free text.

```sh
busctl --user call org.gnome.Shell.Extensions.ExtensionsSync /org/gnome/Shell/Extensions/ExtensionsSync \
  org.gnome.Shell.Extensions.ExtensionsSync Save
```

## Sync Data

A backup has up to three sections, each one optional: `extensions`, `keybindings` and `tweaks`.

- **Keybindings and tweaks** are dumps of fixed lists of settings paths (`app/data/paths.ts`), in the keyfile format that `dconf dump` produces. `GSettingsStore` creates and applies them through GSettings schemas. It only writes keys that a schema declares, with values that parse as the key's type and pass its range check. Custom keyboard shortcuts are the one relocatable schema it supports. Their paths must be listed in the backup's own `custom-keybindings` value and match a strict pattern.
- **Extensions** maps each extension UUID to dumps of the settings paths that the extension's own schemas declare. Restoring uninstalls user extensions missing from the backup, installs missing ones with the Shell's `InstallRemoteExtension` (the Shell asks the user to confirm), and then applies each extension's settings. Extensions Sync never changes its own installation or its own settings.

## Untrusted Input

Everything read from a gist, a snippet or a backup file is treated as untrusted:

- HTTP responses are HTTPS only and streamed with a 5 MiB limit. A local backup file's size is checked before it is read.
- `app/validation.ts` rebuilds the payload into null-prototype objects. Only known sections are kept, extension UUIDs and settings paths must match strict patterns, every value must be a string, and there can be at most 500 extensions with 100 settings paths each. Entries that fail are dropped with a warning that never contains their content.
- Gist and snippet IDs are validated before they go into a URL. The backup location must be a local `file:///` URI.

## Credentials

Tokens are stored in the GNOME Keyring through libsecret (`shared/credentials/`). The preferences window writes them and the app reads them. The Shell process never loads libsecret, and tokens never appear in GSettings, on D-Bus, in logs or in error messages. Tokens left over in GSettings by older versions are moved to the keyring and the old keys are cleared.

## Testing

| Command                       | What it checks                                                                                                                                                                                                      |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm test`                    | Unit tests with 100% coverage. GI modules are replaced by fakes in `tests/mocks/`.                                                                                                                                  |
| `npm run test:mutation`       | Stryker mutation testing, with a required score of 100%.                                                                                                                                                            |
| `npm run test:app`            | Spawns the built app with the real `AppLauncher` on a private session bus. Checks the interface, `Busy`, a `Save` round trip, a clean exit after `Quit`, a restart, and the exit when `org.gnome.Shell` disappears. |
| `npm run check:architecture`  | Process import boundaries, the single literal app launch and no command-line tools, the per-file build, the GJS shebang, and D-Bus naming.                                                                          |
| `npm run check:prerequisites` | That the system tools, typelibs and files each npm process needs are installed. The list lives in `scripts/prerequisites.mjs`, and the build and smoke tests run it first as `pre*` hooks.                          |
| `clean-build` job (CI)        | Installs only `node scripts/prerequisites.mjs --apt` on a fresh runner, then builds, packages and runs every smoke test.                                                                                            |
| `shell-matrix.yml` (CI)       | Enables the extension in real GNOME Shell 47–51 sessions and checks that the app starts, is idle, and exits on disable.                                                                                             |
