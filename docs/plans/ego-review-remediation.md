# EGO Review Remediation: Per-File Build, D-Bus App, No Spawns

- **Status**: Implemented, in final verification (see section 9)
- **Branch**: `fix/gnome-extension-feedback`
- **Started**: 2026-12-21

## 1. Review Feedback

The extensions.gnome.org (EGO) review of this extension asked for three changes:

> Please don't transpile everything into one file.
>
> Also, move all the logic out of the extension to the app. They can communicate via d-bus:
> [D-Bus Guide](https://gjs.guide/guides/gio/dbus.html)
>
> Then, you don't need to do any spawn commands.

A pre-implementation audit also found that data downloaded from a gist, snippet or local backup is trusted without validation. Section 6 lists those vulnerabilities, which are fixed as part of this work. **Every file read from a sync provider is user input and is never trusted.**

## 2. Research Summary

| Question                                   | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What build do reviewers expect?            | [gjs.guide TypeScript guide](https://gjs.guide/extensions/development/typescript.html) uses plain `tsc` with `@girs/*` types and no bundler. The [review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) say "TypeScript must be transpiled to well-formatted JavaScript".                                                                                                                                                                        |
| Where should logic live?                   | [Best practices](https://gjs.guide/extensions/review-guidelines/best-practices.html): "Heavy tasks should be offloaded to a separate app as a dependency and communicating via D-Bus". Reviewers prefer the app outside the package, but accept it bundled when "the files running in a separate process [are] inside a dedicated folder. For example, `app`" ([Discourse](https://discourse.gnome.org/t/ego-submission-bundled-mobile-web-interface-and-gjs-network-helper/39605)). |
| How is a bundled app started?              | D-Bus activation ([GNOME wiki](https://wiki.gnome.org/HowDoI/DBusApplicationLaunching)): a `.service` file whose `Name=` equals the `Gio.Application` ID and whose `Exec=` passes `--gapplication-service`. GSConnect writes one to `~/.local/share/dbus-1/services` on every load. ddterm writes one to `$XDG_RUNTIME_DIR/dbus-1/services` on `enable()`, only when changed, and calls `ReloadConfig`.                                                                              |
| May the extension spawn its bundled app?   | Yes, under conditions. The [review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html) ("Scripts and Binaries") strongly discourage external scripts. Where one is needed it must be GJS, no binaries may be shipped, processes "MUST be spawned carefully and exit cleanly", and a standalone GJS file should start with `#!@GJS@ -m`. shexli follows a spawned `gjs -m <bundled file>` as a reachable module.                                       |
| Can dconf be read/written without the CLI? | dconf ships no GObject-introspection typelib. The only documented spawn-free route is GSettings: `Gio.SettingsSchemaSource` + `Gio.Settings.get_user_value()` / `set_value()`. No existing extension was found that does a generic dconf dump/load without the CLI.                                                                                                                                                                                                                  |
| How are extensions installed without zip?  | `org.gnome.Shell.Extensions.InstallRemoteExtension(uuid)` over D-Bus. GNOME Shell downloads, verifies and installs the extension after showing the user a confirmation dialog.                                                                                                                                                                                                                                                                                                       |
| D-Bus naming                               | Reviewers ask that D-Bus interface names start with `org.gnome.Shell.Extensions` ([review 71517](https://extensions.gnome.org/review/71517), [review 68533](https://extensions.gnome.org/review/68533)).                                                                                                                                                                                                                                                                             |

## 3. Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Build** with plain `tsc` and `@girs/*` types. One `.js` file per `.ts` file and no bundler. Rollup, the GI bridge plugin and the `events` and `fast-xml-parser` runtime dependencies are removed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D2  | **The app ships inside the extension zip** in a dedicated `app/` folder. It is a unique `Gio.Application` run as `gjs -m <ext>/app/main.js`, and `app/main.js` starts with `#!@GJS@ -m` as the review guidelines ask.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D3  | **The extension spawns the app in `enable()`** with ``Gio.Subprocess.new(['gjs', '-m', `${path}/app/main.js`])``: a literal argv and no shell. `disable()` asks it to `Quit` over D-Bus, and it exits once any running sync has finished. _Revised 2026-12-21._ The first implementation used ddterm-style D-Bus activation through a service file, so the extension never spawned anything. The review only says the logic should move to the app and that the two should talk over D-Bus; it does not say how the app is started. The review guidelines allow a GJS script that is "spawned carefully and exit[s] cleanly", and shexli treats a spawned `gjs -m` module as reachable but cannot see D-Bus activation (EGO-P-007). See section 9. |
| D4  | **No shell commands or CLI tools anywhere**: not in the shell process, not in prefs, not in the app. The only process started is the app itself (D3). Settings are read and written through GSettings schemas. The backup wire format stays the dconf keyfile text that `dconf dump` produced, generated and parsed with `GLib.KeyFile`, so existing backups keep working.                                                                                                                                                                                                                                                                                                                                                                         |
| D5  | **Extensions are installed** with the Shell's `InstallRemoteExtension` D-Bus method. GNOME Shell asks the user to confirm each install.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D6  | **Credentials never cross D-Bus.** Tokens stay in the GNOME Keyring (libsecret). Prefs writes them, the app reads them, and the shell process never loads libsecret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| D7  | **The extension is presentation only**: panel menu, notifications and service-file lifecycle. It receives only enumerated status codes from the app and builds all user-facing text itself, so a process impersonating the app cannot inject notification text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 4. Target Architecture

```mermaid
flowchart LR
    subgraph Shell["gnome-shell process"]
        EXT["extension.js<br/>lifecycle only"]
        MENU["shell/statusMenu.js"]
        CLIENT["shell/syncClient.js<br/>Gio.DBusProxy"]
        LAUNCH["shell/appLauncher.js"]
    end
    subgraph Prefs["prefs process (GTK)"]
        PREFS["prefs.js"]
    end
    subgraph App["app process (gjs -m, spawned by the extension)"]
        MAIN["app/main.js<br/>Gio.Application"]
        SVC["app/syncService.js<br/>exported D-Bus object"]
        ENGINE["app/syncEngine.js"]
        REMOTE["app/remote/*<br/>GitHub, GitLab, Local"]
        DATA["app/data/*<br/>extensions, keybindings, tweaks"]
        GS["app/platform/gsettingsStore.js"]
        SHX["app/platform/shellExtensions.js"]
    end
    KEYRING[("GNOME Keyring")]
    DBUSD[["session bus"]]
    SHELLAPI[["org.gnome.Shell.Extensions"]]

    EXT --> MENU & CLIENT & LAUNCH
    LAUNCH -- "spawns; Quit on disable" --> MAIN
    CLIENT -- "Save / Read, Busy, OperationFinished" --> DBUSD
    DBUSD <--> SVC
    MAIN --> SVC --> ENGINE --> REMOTE & DATA
    DATA --> GS & SHX
    SHX --> SHELLAPI
    PREFS -- write tokens --> KEYRING
    REMOTE -- read tokens --> KEYRING
```

### 4.1 Source Layout (`src/` → `dist/`, 1:1)

| Path                                                                      | Process     | Responsibility                                                                                                                           |
| :------------------------------------------------------------------------ | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| `extension.ts`                                                            | shell       | `Extension` subclass: wires shell modules in `enable()`, tears them down in `disable()`                                                  |
| `shell/statusMenu.ts`                                                     | shell       | Panel button: Upload, Download, Preferences; busy icon                                                                                   |
| `shell/syncClient.ts`                                                     | shell       | Async `Gio.DBusProxy` to the app; `Busy` property and `OperationFinished` signal; enum validation                                        |
| `shell/appLauncher.ts`                                                    | shell       | Spawns the app with `gjs -m`, waits for its bus name, asks it to `Quit` on disable                                                       |
| `shell/notifier.ts`                                                       | shell       | Maps status codes to translated text; honours `show-notifications`                                                                       |
| `prefs.ts`                                                                | prefs       | `ExtensionPreferences` UI; stores credentials in the keyring                                                                             |
| `app/main.ts`                                                             | app         | Entry point: runs the application and exits with its status                                                                              |
| `app/bootstrap.ts`                                                        | app         | Composition root: loads the extension's settings and wires the real adapters                                                             |
| `app/application.ts`                                                      | app         | Unique `Gio.Application`; holds itself until `Quit`; exports the service in `vfunc_dbus_register`; quits if `org.gnome.Shell` disappears |
| `app/syncService.ts`                                                      | app         | Implements the D-Bus interface; hold/release around work; rejects concurrent operations                                                  |
| `app/syncEngine.ts`                                                       | app         | Save: collect data and upload. Read: download, validate, apply                                                                           |
| `app/remote/{github,gitlab,local,index,types}.ts`                         | app         | Sync providers, provider factory, provider and HTTP types                                                                                |
| `app/data/{extensionsProvider,settingsDumpProvider,paths,types,index}.ts` | app         | Data providers, allow-listed settings paths, `DataRegistry`                                                                              |
| `app/platform/gsettingsStore.ts`                                          | app         | dconf-keyfile-compatible dump/load through GSettings schemas                                                                             |
| `app/platform/shellExtensions.ts`                                         | app         | `org.gnome.Shell.Extensions` client: list, info, install, uninstall                                                                      |
| `app/platform/soup3Transport.ts`                                          | app         | HTTPS-only transport with a streamed response size limit                                                                                 |
| `app/validation.ts`                                                       | app         | Validators for all untrusted input                                                                                                       |
| `shared/dbus.ts`                                                          | all         | Bus name, object path, interface XML, status enums (no GI imports)                                                                       |
| `shared/settings.ts`                                                      | all         | Settings schema ID, provider enums, data-provider flag helpers                                                                           |
| `app/platform/files.ts`                                                   | app         | Async `Gio.File` helpers (read, write, size)                                                                                             |
| `shared/credentials/*`                                                    | prefs + app | Credential port, libsecret store, legacy-key migration                                                                                   |
| `shared/utils.ts`                                                         | all         | `logger`, `format` (no GI imports)                                                                                                       |

### 4.2 D-Bus Contract

- **Bus name / application ID**: `org.gnome.Shell.Extensions.ExtensionsSync`
- **Object path**: `/org/gnome/Shell/Extensions/ExtensionsSync`
- **Interface**: `org.gnome.Shell.Extensions.ExtensionsSync`

```xml
<node>
  <interface name="org.gnome.Shell.Extensions.ExtensionsSync">
    <method name="Save" />
    <method name="Read" />
    <method name="Quit" />
    <property name="Busy" type="b" access="read" />
    <signal name="OperationFinished">
      <arg name="operation" type="s" />
      <arg name="result" type="s" />
    </signal>
  </interface>
</node>
```

- `Save` and `Read` start an operation and return at once. If an operation is already running they fail with the D-Bus error `org.gnome.Shell.Extensions.ExtensionsSync.Error.Busy`.
- `operation` ∈ {`save`, `read`}. `result` ∈ {`success`, `failure`}. The extension ignores any other value.
- No argument, property or signal carries credentials, file contents or free-form text.
- `Quit` asks the app to exit as soon as no operation is running. After `Quit`, `Save` and `Read` fail with the Busy error.

CLI usage changes from calling `org.gnome.Shell` to:

```sh
busctl --user call org.gnome.Shell.Extensions.ExtensionsSync /org/gnome/Shell/Extensions/ExtensionsSync org.gnome.Shell.Extensions.ExtensionsSync Save
```

### 4.3 Starting and Stopping the App

```js
Gio.Subprocess.new(['gjs', '-m', `${this.extensionPath}/app/main.js`], Gio.SubprocessFlags.NONE);
```

- The argv is literal: no shell, no `bash -c`, and `gjs` is looked up in `PATH` by Gio. `check:architecture` allows exactly this one call, and only in `shell/appLauncher.ts`.
- The app is a unique `Gio.Application`. A second copy only activates the running one and exits, so starting it again is always safe.
- `disable()` calls `Quit` with `NO_AUTO_START`, and kills a copy that has not registered on the bus yet. The app also quits when `org.gnome.Shell` disappears after being seen, so it is never orphaned.

### 4.4 Settings Through GSettings (replaces `dconf dump/load`)

- **Dump `<base>`**: enumerate the non-relocatable schemas of a schema source whose path starts with `<base>`. For every key with a user value (`get_user_value`), write `key=<GVariant text with type annotations>` into a `GLib.KeyFile`. The group is `/` for `<base>` itself, otherwise the relative sub-path, which matches `dconf dump` output.
- **Load `<base>`**: parse with `GLib.KeyFile`. For every group, resolve the absolute path. It must be under `<base>`, be a valid dconf directory path, and match exactly one known schema path. For every key, the schema must have that key, the value must parse as the schema's type (`GLib.Variant.parse`) and pass `range_check`. Invalid entries are skipped and logged. Writes are batched with `delay()` / `apply()`, then `Gio.Settings.sync()`.
- **Relocatable schemas**: only custom media-key keybindings are supported (`org.gnome.settings-daemon.plugins.media-keys.custom-keybinding`). Child paths must match `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/<[A-Za-z0-9_-]+>/` and must be listed in the backup's own `custom-keybindings` value. Other relocatable paths are skipped (documented limitation).
- **Extension settings** use a schema source built from `<extension path>/schemas` (from `GetExtensionInfo`), so only paths declared by that extension's own schemas can be written. Restore therefore installs missing extensions first, then applies their settings.

## 5. Behaviour Changes

| Area                  | Before                                                        | After                                                                                                           |
| :-------------------- | :------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------- |
| CLI D-Bus target      | `org.gnome.Shell` `/com/github/richardnpaul/ExtensionsSync`   | `org.gnome.Shell.Extensions.ExtensionsSync` `/org/gnome/Shell/Extensions/ExtensionsSync`; methods `Save`/`Read` |
| Installing extensions | Silent download + `unzip` into the user's extension directory | Shell confirmation dialog per extension (`InstallRemoteExtension`)                                              |
| Settings restore      | Any dconf path/key from the backup                            | Only schema-declared keys with correctly typed values under allow-listed paths                                  |
| Unknown dconf keys    | Synced                                                        | Not synced (no schema)                                                                                          |
| Relocatable schemas   | Synced                                                        | Only custom media-key keybindings                                                                               |

## 6. Security Findings to Fix

| ID  | Severity | Finding                                                                                                                                                                                                                                                                                            | Fix                                                                                                                                                                       |
| :-- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1  | Critical | **Command injection.** Keybinding/tweak/extension schema paths from the downloaded backup are interpolated into `bash -c "dconf load ${schemaPath} < …"` inside gnome-shell.                                                                                                                       | Spawns removed (D4). Paths must be in the allow-list (keybindings, tweaks) or declared by the extension's own schemas, and match a strict path grammar.                   |
| S2  | High     | **Path traversal.** Extension UUIDs from the backup build `~/.local/share/gnome-shell/extensions/<uuid>`, and the downloaded zip is unzipped there.                                                                                                                                                | Installation delegated to the Shell (D5). UUIDs validated against `^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$`, without `..`, and at most 128 characters.                          |
| S3  | High     | **Arbitrary settings writes.** `dconf load` writes any key and any value type under the given path.                                                                                                                                                                                                | Schema-typed writes only (section 4.4).                                                                                                                                   |
| S4  | Medium   | **Unvalidated payload shape.** `JSON.parse` results are used as `SyncData` directly; non-string values, unexpected keys and prototype keys (`__proto__`, `constructor`, `prototype`) flow through.                                                                                                 | `validation.parseSyncData()` builds new null-prototype objects from allow-listed keys and string values only. Unknown or invalid entries are dropped and logged.          |
| S5  | Medium   | **Unbounded input size.** HTTP responses and local backup files are read in full regardless of size.                                                                                                                                                                                               | 5 MiB limit on HTTP bodies (streamed, checked per chunk) and backup files (checked before reading). At most 500 extensions per backup and 100 schema paths per extension. |
| S6  | Medium   | **URL injection.** The gist and snippet IDs from settings are interpolated into API URLs unvalidated.                                                                                                                                                                                              | Gist ID `^[0-9a-f]{1,64}$`, snippet ID `^[0-9]{1,20}$`, and `encodeURIComponent` anyway. HTTPS URLs are constants.                                                        |
| S7  | Medium   | **Unsafe backup location.** `backup-file-location` accepts any URI scheme.                                                                                                                                                                                                                         | Only `file://` URIs with an absolute local path are accepted.                                                                                                             |
| S8  | Low      | **Notification text from IPC.** Free-form status text would let any same-user process that owns the bus name show arbitrary notifications.                                                                                                                                                         | Enumerated status codes only (D7).                                                                                                                                        |
| S9  | Low      | **Secrets in logs/errors.** Error paths must never include tokens or response bodies.                                                                                                                                                                                                              | Errors carry status codes and provider names only. Covered by tests that assert the token is absent from logged output.                                                   |
| S12 | High     | **Credential hijack through self-settings.** A backup carrying settings for this extension's own UUID could write the legacy `github-user-token` / `github-gist-id` keys. Credential migration would then move attacker values into the keyring, and later uploads would go to an attacker's gist. | Restore never uninstalls, installs or writes settings for this extension's own UUID. Covered by a regression test.                                                        |
| S10 | Info     | **Custom keybinding commands.** Syncing custom keybindings means a backup can set the command a shortcut runs. This is inherent to the feature.                                                                                                                                                    | Restricted to the validated paths in section 4.4. Documented in the README so users protect their gist or snippet like a credential.                                      |
| S11 | Info     | **Other extensions' secrets.** Other extensions that store secrets in GSettings have those values uploaded with their settings (existing behaviour).                                                                                                                                               | Documented in the README.                                                                                                                                                 |

## 7. Work Breakdown

Each step follows TDD (`.agents/rules/tdd-rules.md`) and ends with the verification meta-loop (`.agents/rules/verification-validation-rules.md`).

1. **Docs and rules**: this plan, plus the new architecture, packaging and untrusted-input gates in the verification rules.
2. **Build toolchain**: add `@girs/*`; `tsconfig` for `module: NodeNext` with relative `.js` imports; `tsc` build plus a resource copy script; remove Rollup and the runtime dependencies; vitest aliases for `gi://` mocks; Stryker config; `scripts/check-architecture.mjs`.
3. **Shared layer**: `shared/dbus.ts`, `shared/utils.ts`, `shared/credentials/*`.
4. **App platform**: `validation.ts`, `gsettingsStore.ts`, `shellExtensions.ts`, `soup3Transport.ts`.
5. **App domain**: data providers, remote providers, `syncEngine.ts`.
6. **App runtime**: `syncService.ts`, `application.ts`, `main.ts`.
7. **Shell side**: `appLauncher.ts` (replacing the first version's `serviceInstaller.ts`), `syncClient.ts`, `notifier.ts`, `statusMenu.ts`, `extension.ts`.
8. **Prefs**: imports moved to shared modules; remove the unused `PrefsViewModel`, which references a non-existent `synced-components` key.
9. **Tooling**: package script, i18n extraction file list, prefs smoke scripts, `scripts/test-app.js` D-Bus smoke test, CI workflows.
10. **Docs**: README (architecture, CLI, limitations, security notes) and `docs/architecture.md`.

## 8. Acceptance Criteria

- `dist/` mirrors `src/` one file per module; no bundler in `package.json`.
- The only process launch in `src/` and `dist/` is the literal `gjs -m <ext>/app/main.js` call in `shell/appLauncher`; there is no `bash -c`, other `spawn*` call or `execute(`.
- The shell process imports nothing from `app/` or `shared/credentials/`, and does not import `Secret` or `Soup`.
- `npm run check:architecture` passes. It enforces the import boundaries above.
- `npm run test:app` spawns the app with the real `AppLauncher` on a private session bus. It finds the interface, reads `Busy == false`, completes a `Save` → `OperationFinished` round trip, and sees the process exit after `Quit` and after `org.gnome.Shell` disappears.
- The shell-matrix CI job checks, inside real GNOME Shell 47–51 sessions, that the app is running and idle after enable and has exited after disable.
- `shexli` reports 0 errors and 0 warnings.
- All existing quality gates pass: 100% coverage, a 100% mutation score, lint, typecheck, `shexli`, and the LTR/RTL prefs smoke tests.
- Every finding in section 6 has a regression test.
- The build and every documented npm process pass on a clean machine that has only the packages in `scripts/prerequisites.mjs` (the CI `clean-build` job). A missing tool is reported by name and package before the process starts. The README and CI install lists are tested against that file.

## 9. Status and Open Items

All ten steps are implemented. Verification results and open items:

- **shexli EGO-L-005** (resolved): shexli treats `= null` as a release but misses `= undefined`, because tree-sitter parses `undefined` as its own node type. `disable()` therefore releases the `Gio.Settings` reference with `null`.
- **shexli EGO-P-007** (resolved by D3's revision): "JavaScript files should be reachable from `extension.js` or `prefs.js`". shexli follows `import` statements and spawned `gjs -m` modules, but not D-Bus activation, so the first version's `app/` modules were flagged. Spawning the app with a literal `gjs -m` argv makes them reachable, and shexli now reports 0 findings.
- **Build prerequisites** (resolved 2026-12-24): `npm run build` failed on a contributor's host with `msgfmt: not found`. The README listed neither `gettext` nor `zip`, and every gate had been run only in the devcontainer. `scripts/prerequisites.mjs` is now the single list of prerequisites. `pre*` hooks check it, tests keep the README and CI in step with it, and a CI clean-build job installs only that list.
- **`#!@GJS@ -m`**: added to `app/main.ts`. The review guidelines ask for this first line on standalone GJS scripts.
