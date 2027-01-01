---
trigger: always_on
---

# Verification and Test Suite Validation Rules

These rules govern mandatory verification, test suite execution, code reviews, and quality gates that every agent **MUST** satisfy before considering any task, feature, bug fix, or refactoring complete.

## 1. The Verification & Validation Meta-Loop Architecture

Validation is structured as an **Outer Convergence Loop** enclosing the 6 Quality Gates and **Two Inner Loops** (Code Review and Security Review).

An agent is only permitted to break out of the Outer Loop when an entire pass completes with **zero changes made** across all phases.

```mermaid
flowchart TD
    StartOuter(["Start Outer Validation Loop"]) --> ResetFlag["Reset: changes_made = false"]
    ResetFlag --> Phase1["Phase 1: Run All 6 Quality Gates"]
    Phase1 --> GatesPass{"All 6 Gates Pass?"}
    GatesPass -- "No" --> FixGates["Fix gate failures via TDD<br/>Set: changes_made = true"]
    FixGates --> Phase1
    GatesPass -- "Yes" --> Phase2["Phase 2: Inner Code Review Loop<br/>(code-review-and-quality skill)"]

    Phase2 --> ReviewCheck{"Any Code Review Findings?"}
    ReviewCheck -- "Yes" --> FixReview["Address all findings via TDD<br/>Set: changes_made = true"]
    FixReview --> Phase2
    ReviewCheck -- "No" --> Phase3["Phase 3: Inner Security Review Loop<br/>(security-review skill)"]

    Phase3 --> SecCheck{"Any Security Findings?"}
    SecCheck -- "Yes" --> FixSec["Address all findings via TDD<br/>Set: changes_made = true"]
    FixSec --> Phase3
    SecCheck -- "No" --> ConvergenceCheck{"Were any changes made in this pass?<br/>(changes_made == true?)"}

    ConvergenceCheck -- "Yes (Changes made)" --> RestartOuter["Restart Outer Loop from Phase 1"]
    RestartOuter --> StartOuter
    ConvergenceCheck -- "No (Zero changes)" --> Complete(["Convergence Reached: Verification Complete"])
```

### The Convergence Protocol:

1. **Initialize Outer Iteration**: Track whether any files are modified during this outer loop pass (`changes_made = false`).
2. **Phase 1: Quality Gates Execution**: Run the 6 zero-tolerance quality gates. If code or tests must be updated to pass, mark `changes_made = true`.
3. **Phase 2: Inner Code Review Loop**: Invoke the `code-review-and-quality` skill. If findings exist, resolve them completely, mark `changes_made = true`, and re-review until zero findings remain.
4. **Phase 3: Inner Security Review Loop**: Invoke the `security-review` skill. If security findings exist, resolve them completely, mark `changes_made = true`, and re-scan until zero findings remain.
5. **Phase 4: Outer Loop Convergence Decision**:
   - If `changes_made === true`: Code or tests were modified during gate resolution or review fixes. These changes may have introduced regressions, impacted coverage, or spawned mutants. **Restart the Outer Loop from Phase 1**.
   - If `changes_made === false`: All quality gates passed cleanly, code review returned 0 findings on initial scan, and security review returned 0 findings on initial scan without requiring any modifications. **Break out of the loop — verification is complete.**

---

## 2. Phase 1: Zero-Tolerance Quality Gates

Every change to production, test, or configuration code **MUST** pass all six quality gates with 100% compliance:

### Gate 1: Unit & Integration Tests (`npm test`)

- **Requirement**: The Vitest test suite (`vitest run`) must pass completely with **zero test failures**.
- **No Skipped Tests**: Existing tests must never be disabled, skipped (`it.skip`, `test.skip`, `describe.skip`), or commented out to force a green test suite.
- **TDD Compliance**: Every new feature or bug fix must be preceded by a failing test that passes only after production code changes (per `tdd-rules.md`).

### Gate 2: Code Coverage Baseline (`npm run test:coverage`)

- **Requirement**: Code coverage must maintain a strict **100% baseline** across all metrics as configured in `vitest.config.ts`:
  - **100% Statements**
  - **100% Branches**
  - **100% Functions**
  - **100% Lines**
- **No Coverage Drops**: Any new code paths, conditional branches (including error handling, edge cases, and default cases), or helper functions must have full test coverage.

### Gate 3: Mutation Testing & Zero Surviving Mutants (`npm run test:mutation`)

- **Requirement**: Stryker mutation testing (`stryker run`) must achieve a **100.00% Mutation Score** with **zero surviving mutants** (`Survived: 0`).
- **Configuration Enforcement**: Stryker is configured with `thresholds.break: 100`. Any surviving mutant causes the build to fail.
- **Root Cause Resolution**: Surviving mutants indicate missing test assertions or redundant production code. Agents must:
  1. Add precise, behavioral assertions that kill the mutant, OR
  2. Simplify/refactor the production code to eliminate untestable or unreachable redundant branches (applying the Transformation Priority Premise).
  3. Never suppress Stryker mutation checks using mutation comments (e.g. `// Stryker disable`) unless explicitly approved by the user.

### Gate 4: Static Analysis, Linter & Type Integrity (`npm run lint` & `npm run typecheck`)

- **TypeScript Integrity**: `npm run typecheck` (`tsc --noEmit`) must complete with **0 errors**. No `any` escapes or suppressed compiler diagnostics.
- **ESLint**: `npm run lint` (`eslint --ext .ts src/`) must pass with **0 errors and 0 warnings**.
- **Pre-commit Integrity**: `pre-commit run --all-files` must pass cleanly across all formatting and repository hygiene hooks.

### Gate 5: GNOME Shell Production Package & EGO Review (`npm run build:package` & `shexli`)

- **Production Extension Package**: `npm run build:package` must execute cleanly:
  - Compiles TypeScript per file (`tsc -p tsconfig.build.json`, one `.js` per `.ts`, no bundler)
  - Compiles GSettings schema (`glib-compile-schemas`)
  - Compiles all gettext `.po` translation catalogs (`node scripts/build-locales.mjs`)
  - Packages valid zip bundle (`dist/extensions-sync@richardnpaul.github.com.zip`)
- **EGO Review Validation**: `shexli dist/extensions-sync@richardnpaul.github.com.zip` (GNOME Extensions Review linter) must pass with **0 errors and 0 warnings**.
- **Headless Preferences Smoke Tests**: Both LTR and RTL preferences rendering must pass:
  - `npm run test:prefs` (standard LTR preferences UI test)
  - `npm run test:prefs:rtl` (Right-To-Left mirrored preferences UI test)
- **App Smoke Test**: `npm run test:app` must spawn the app with the real `AppLauncher` on a private session bus. It must find the `org.gnome.Shell.Extensions.ExtensionsSync` interface, read `Busy == false`, complete a `Save` round trip, and confirm that the process exits after `Quit` and after `org.gnome.Shell` disappears.
- **EGO Review Validation** also requires `app/` to be reachable: shexli EGO-P-007 must not appear.

### Gate 5a: Clean-Environment Build & Documented Processes (`npm run check:prerequisites`)

A gate that has passed only in the devcontainer has **not** passed. The devcontainer has tools a contributor's machine may lack. (For example, `msgfmt` was missing on a host and `npm run build` failed while every gate in the devcontainer was green.)

- **Single Source of Prerequisites**: `scripts/prerequisites.mjs` is the only list of system tools, typelibs and files that the npm processes need, grouped by process (`build`, `test:app`, `test:prefs`, `translations`). The README install commands, the devcontainer and the CI clean-build job must all match it. `tests/scripts/prerequisites.test.ts` enforces that the README and CI match it.
- **Fail Clearly**: Every npm process that needs system tools has a `pre*` hook that runs the prerequisite check for its group. The hook exits non-zero and names each missing tool and its Debian/Ubuntu package. A missing tool must never surface first as a raw shell error such as `msgfmt: not found`.
- **Clean Build in CI**: The `clean-build` job in `ci.yml` starts from a fresh `ubuntu-latest` runner. It installs only `$(node scripts/prerequisites.mjs --apt)`, then runs `npm ci`, `npm run check:prerequisites`, `build:package`, `check:architecture`, `test:app`, `test:prefs`, `test:prefs:rtl` and `translations:extract`. This job must pass before the work counts as done.
- **Every Documented Process Is Exercised**: Each npm script that the README tells contributors to run must be run and must pass, locally and in that job. When a process is added or changes what it needs, update `scripts/prerequisites.mjs` in the same change.
- **Missing-Tool Check**: When a process gains a system dependency, run it once with that tool removed from `PATH`. Confirm that the `pre*` hook fails with the clear report.

### Gate 6: Architecture, Packaging & Untrusted-Input Invariants (`npm run check:architecture`)

These invariants come from the extensions.gnome.org review and are recorded in `docs/plans/ego-review-remediation.md`. `npm run check:architecture` enforces them automatically and must report **0 violations**. Agents must also confirm them manually during code review.

1. **No Bundling (Per-File Output)**:
   - The build is plain `tsc`. Rollup, Webpack, esbuild or any other bundler or minifier **MUST NOT** be used.
   - Every `dist/**/*.js` file **MUST** correspond 1:1 to a `src/**/*.ts` file, and the output must stay readable, well-formatted JavaScript.
   - Source imports are relative and end in `.js`. GI libraries are imported natively (`import Gio from 'gi://Gio'`).
2. **No Shell Commands or CLI Tools; One Bundled App Process**:
   - The only process ever started is the bundled GJS app. `src/shell/appLauncher.ts` spawns it exactly once, with the literal argv ``Gio.Subprocess.new(['gjs', '-m', `${this.extensionPath}/app/main.js`], Gio.SubprocessFlags.NONE)``. No other file may start a process. This follows the review guidelines' "Scripts and Binaries" rules: the script is GJS, no binaries are shipped, and the process is spawned carefully and exits cleanly.
   - `src/` and `dist/` **MUST NOT** contain any other `Gio.Subprocess`, `Gio.SubprocessLauncher`, `GLib.spawn*`, `trySpawn*`, `bash -c` or `sh -c` call, or an `execute(` helper.
   - `src/app/main.ts` starts with `#!@GJS@ -m`, as the review guidelines ask for standalone GJS scripts.
   - Desktop functionality goes through D-Bus (`org.gnome.Shell.Extensions`, `org.freedesktop.DBus`) and settings through GSettings schemas. Never use the `dconf`, `gsettings`, `gnome-extensions`, `unzip` or `glib-compile-schemas` CLIs.
3. **The Extension Is Presentation Only**:
   - The shell process (`src/extension.ts`, `src/shell/**`) contains only lifecycle wiring, panel UI, notifications, the D-Bus client and the app launcher. All sync, data, network and credential logic lives in the app (`src/app/**`).
   - The shell process **MUST NOT** import from `src/app/**` or `src/shared/credentials/**`, nor import `gi://Secret` or `gi://Soup`.
   - Code running in a separate process stays in the dedicated `app/` folder.
4. **Process Library Isolation**:
   - Shell process: no `Gtk`, `Gdk`, `Adw`.
   - Prefs process and app: no `St`, `Clutter`, `Meta`, `Shell`, or `resource:///org/gnome/shell/ui/*`.
   - The app is headless: no `Gtk`, `Gdk`, `Adw` either.
   - `src/shared/**` imports no UI or Shell library.
5. **D-Bus Contract**:
   - Bus name, object path and interface names start with `org.gnome.Shell.Extensions`.
   - No method, property or signal may carry credentials, file contents or free-form text. Status is reported only through the enumerated values in `src/shared/dbus.ts`, and the extension **MUST** reject anything else.
   - Every D-Bus export, proxy, name watch and signal connection made in `enable()` is released in `disable()`.
6. **App Process Lifecycle**:
   - `enable()` spawns the app. It is a unique `Gio.Application`, so a second copy only activates the running one and exits.
   - The extension talks to the app only over D-Bus. If the app is not running when the user starts a sync (for example after a crash), the extension spawns it again first.
   - `disable()` calls the app's `Quit` method (with `NO_AUTO_START`). The app finishes any running sync, then exits. A copy that has not registered on the bus yet is killed.
   - The app also quits when the `org.gnome.Shell` bus name disappears after being seen, so it can never outlive the Shell.
7. **Credentials**:
   - Tokens live only in the GNOME Keyring (libsecret). They are written by prefs and read by the app.
   - Tokens **MUST NOT** be stored in GSettings, sent over D-Bus, logged, or included in error messages. Tests assert their absence from logged output.
8. **Untrusted Input (never trust user input)**:
   - Everything read from a sync provider (GitHub gist, GitLab snippet, local backup file), every GSettings value and every D-Bus argument is untrusted. It **MUST** pass through `src/app/validation.ts` before use.
   - Payloads are size-limited (5 MiB per body or file) and count-limited, and parsed into null-prototype objects from allow-listed keys only. `__proto__`, `constructor` and `prototype` keys are rejected.
   - Extension UUIDs, dconf paths, gist and snippet IDs and backup URIs **MUST** match their strict validators before use in a URL, file path or D-Bus call. Never interpolate untrusted values into commands, paths or URLs.
   - Settings are restored only through GSettings. Each key must exist in a known schema at an allow-listed path, and each value must parse as that key's type and pass `range_check`.
   - Every validator has regression tests covering malicious inputs: injection strings, `../` traversal, prototype keys, oversize payloads and wrong types.

---

## 3. Phase 2: Inner Code Review Loop (`code-review-and-quality`)

The agent **MUST** execute an iterative review loop adhering to the `code-review-and-quality` skill (`.agents/skills/code-review-and-quality/SKILL.md`):

1. **Review Execution**: Evaluate modified code across all five core dimensions:
   - **Correctness**: Spec conformance, boundary conditions, edge cases, error propagation.
   - **Readability & Simplicity**: Clear naming, clean control flow, no dead code, minimal cognitive complexity.
   - **Architecture**: Proper modular boundaries, clean dependency direction, avoidance of layer leaks.
   - **Security Hygiene**: Safe input sanitization, parameterized queries, output encoding.
   - **Performance**: No unbounded loops, no unnecessary re-renders, clean memory management.
2. **Remediation**:
   - If findings are reported (Critical, Required, or Improvements):
     - Address **every finding** with concrete code improvements.
     - Follow TDD rules if behavioral or logic changes are required.
     - Mark `changes_made = true`.
     - Re-run the code review evaluation against the updated code.
3. **Loop Termination**: Continue looping until the code review returns **zero outstanding findings**.

---

## 4. Phase 3: Inner Security Review Loop (`security-review`)

The agent **MUST** execute an iterative security audit loop adhering to the `security-review` skill (`.agents/skills/security-review/SKILL.md`):

1. **Audit Scope**: Inspect all modified files, touched components, and data paths:
   - **Dependency Audit**: Verify no vulnerable dependencies or risky pinned versions in `package.json`.
   - **Secrets & Sensitive Data**: Scan for exposed API keys, credentials, tokens (GitHub Personal Access Tokens, GitLab Tokens), or unencrypted logging.
   - **GNOME Shell & GJS Security**:
     - Trace D-Bus export endpoints (`wrapJSObject`, `export_action_group`) ensuring parameter validation, `org.gnome.Shell.Extensions` naming, and that no credential or free-form text crosses the bus.
     - Trace D-Bus client handlers in the extension, ensuring only enumerated status values are accepted.
     - Trace HTTP communication (`Soup3Transport`, API providers) for secure token headers, HTTPS enforcement, validated IDs in URLs and response size limits.
     - Confirm that the only process execution is the single literal `gjs -m <extension>/app/main.js` launch in `src/shell/appLauncher.ts`. Any other `Gio.Subprocess`, `GLib.spawn*` or CLI command is a finding.
     - Audit file operations (local JSON backup import/export) for directory traversal, unsafe URI schemes or unsafe path handling.
     - Trace every untrusted input (gist/snippet/backup payloads) through `src/app/validation.ts` into GSettings writes and Shell D-Bus calls, per Gate 6.8.
   - **Data Flow Analysis**: Trace all untrusted user inputs (GSettings configuration, remote API responses) into storage and UI sinks.
2. **Remediation**:
   - If security findings are identified at any severity (CRITICAL, HIGH, MEDIUM, LOW, INFO):
     - Implement rigorous security patches addressing the vulnerability.
     - Add security regression tests per `tdd-rules.md`.
     - Mark `changes_made = true`.
     - Re-run the security review evaluation against the updated codebase.
3. **Loop Termination**: Continue looping until the security review returns **zero outstanding findings**.

---

## 5. Mandatory Verification Sequence Within Iterations

Within each iteration of the outer loop, agents **MUST** execute tasks in the following strict order:

1. **TDD Red-Green Cycle**: Run `npm test` during development to confirm failing and passing states.
2. **Type Checking & Code Formatting**: Run `npm run typecheck` and `pre-commit run --all-files` to ensure syntactic, type, and formatting correctness.
3. **Full Coverage Verification**: Run `npm test` (`vitest run --coverage`) to confirm that all 4 coverage dimensions remain at 100%.
4. **Production Package, Smoke Tests & Shexli**: Run `npm run build:package`, `shexli dist/extensions-sync@richardnpaul.github.com.zip`, `npm run test:prefs`, `npm run test:prefs:rtl`, and `npm run test:app`.
   4a. **Prerequisites & Documented Processes**: Run `npm run check:prerequisites` and every npm script the README documents (Gate 5a). Confirm that the CI `clean-build` job passed on the pushed branch.
   4b. **Architecture Invariants**: Run `npm run check:architecture` (Gate 6) against `src/` and the built `dist/`.
5. **Mutation Testing**: Run `npm run test:mutation` to prove complete mutant slaughter (100% score).
6. **Inner Code Review Loop**: Iterate until 0 findings remain.
7. **Inner Security Review Loop**: Iterate until 0 findings remain.
8. **Convergence Check**: Check if any changes were made; if yes, repeat from step 1.

---

## 6. Diagnostic Execution Guidelines

- **Scratch Scripts**: When diagnosing surviving mutants or analyzing review reports, agents **MUST** write analysis scripts to `scratch/<script-name>.js` per `command-execution-rules.md` and execute them as single-line commands.
- **Incremental State**: Stryker uses `"incremental": true`. If cache anomalies or out-of-sync mutants are suspected, clear the specific mutant in `reports/stryker-incremental.json` or clean `.stryker-tmp/` rather than disabling mutation rules.

---

## 7. Final Sign-Off and Reporting

An agent **MUST NOT** conclude a task, report completion, or request review without explicitly confirming that **the outer loop has converged with zero changes on its final pass**, and stating the verified status of all gates:

- **Convergence Status**: Outer loop completed with 0 changes made on the final iteration
- **Unit Tests**: Pass count / 100% green (0 failures)
- **Coverage**: Statements 100%, Branches 100%, Functions 100%, Lines 100%
- **Mutation Score**: 100.00% (0 surviving mutants)
- **Typecheck, Linter & Pre-commit**: 0 errors, 0 warnings
- **Production Package & EGO Review**: `dist/extensions-sync@richardnpaul.github.com.zip` and `shexli` clean (0 errors, 0 warnings)
- **Preferences & App Smoke Tests**: LTR and RTL prefs passed; app D-Bus smoke test passed
- **Clean-Environment Build (Gate 5a)**: `check:prerequisites` passed; every documented npm process ran and passed; the README, CI and `scripts/prerequisites.mjs` agree; the CI `clean-build` job is green (or state plainly that it has not run yet because the branch is not pushed)
- **Architecture Invariants (Gate 6)**: `check:architecture` 0 violations (per-file output, single literal app launch and no CLI tools, presentation-only extension, process isolation, D-Bus contract, credentials, untrusted input)
- **Code Review**: 0 outstanding findings
- **Security Review**: 0 outstanding findings
