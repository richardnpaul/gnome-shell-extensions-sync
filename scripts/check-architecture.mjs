// Enforces the architecture, packaging and untrusted-input invariants
// (Gate 6 in .agents/rules/verification-validation-rules.md).
// Usage: node scripts/check-architecture.mjs  (checks src/ and, if built, dist/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');
const violations = [];

const walk = (dir, extension) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full, extension);
        return entry.name.endsWith(extension) && !entry.name.endsWith('.d.ts') ? [full] : [];
      })
    : [];

const rel = (file) => path.relative(root, file);

// --- 1. No bundling: package.json must not depend on a bundler or minifier.
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
for (const name of Object.keys(deps)) {
  if (/^(rollup|@rollup\/|webpack|esbuild|terser|parcel|uglify|@swc\/|babel-minify)/.test(name)) {
    violations.push(`package.json: bundler/minifier dependency "${name}" is not allowed`);
  }
}
const buildSteps = (pkg.scripts['build:ts'] ?? '').split('&&').map((step) => step.trim());
if (!buildSteps.some((step) => /^tsc(?:\s|$)/.test(step))) {
  violations.push('package.json: build:ts must compile with plain tsc');
}

// --- 2. No shell commands or CLI tools. The only process ever started is the
// bundled GJS app, spawned once by shell/appLauncher with a literal argv.
const APP_LAUNCH =
  /Gio\.Subprocess\.new\(\s*\[\s*'gjs',\s*'-m',\s*`\$\{this\.extensionPath\}\/app\/main\.js`\s*\],\s*Gio\.SubprocessFlags\.NONE,?\s*\)/g;
const LAUNCHER = new Set(['shell/appLauncher.ts', 'shell/appLauncher.js']);
const SPAWN = [
  /\bSubprocess(Launcher)?\s*\.\s*new\b/,
  /\bnew\s+(Gio\.)?Subprocess(Launcher)?\b/,
  /\bSubprocessLauncher\b/,
  /\bspawn(_\w+)?\s*\(/,
  /\bspawn_(async|sync|command_line)\w*/,
  /\btrySpawn\w*/,
  /['"`](ba)?sh['"`]\s*,\s*['"`]-c['"`]/,
  /\b(ba)?sh -c\b/,
  /\bexecute\s*\(/,
];
const sourceFiles = walk(src, '.ts');
const distFiles = walk(dist, '.js');
const launches = { src: 0, dist: 0 };
for (const [kind, base, files] of [
  ['src', src, sourceFiles],
  ['dist', dist, distFiles],
]) {
  for (const file of files) {
    const local = path.relative(base, file).split(path.sep).join('/');
    let text = fs.readFileSync(file, 'utf8');
    const found = text.match(APP_LAUNCH)?.length ?? 0;
    if (found && !LAUNCHER.has(local)) violations.push(`${rel(file)}: only shell/appLauncher may start the app`);
    launches[kind] += found;
    text = text.replace(APP_LAUNCH, '');
    for (const pattern of SPAWN) {
      if (pattern.test(text)) violations.push(`${rel(file)}: subprocess usage matches ${pattern}`);
    }
  }
}
if (launches.src !== 1) violations.push(`src: expected exactly one app launch, found ${launches.src}`);
if (distFiles.length && launches.dist !== 1) {
  violations.push(`dist: expected exactly one app launch, found ${launches.dist}`);
}
// The review guidelines ask standalone GJS scripts to say so on their first line.
if (!fs.readFileSync(path.join(src, 'app', 'main.ts'), 'utf8').startsWith('#!@GJS@ -m\n')) {
  violations.push('src/app/main.ts: must start with "#!@GJS@ -m"');
}

// --- 3/4. Process boundaries and library isolation.
const area = (file) => {
  const r = path.relative(src, file).split(path.sep).join('/');
  if (r === 'extension.ts' || r.startsWith('shell/')) return 'shell';
  if (r === 'prefs.ts' || r.startsWith('prefs/')) return 'prefs';
  if (r.startsWith('app/')) return 'app';
  if (r.startsWith('shared/')) return 'shared';
  return 'unknown';
};

const UI = ['gi://Gtk', 'gi://Gdk', 'gi://Adw'];
const SHELL_LIBS = ['gi://St', 'gi://Clutter', 'gi://Meta', 'gi://Shell', 'resource:///org/gnome/shell/'];
const rules = {
  shell: { modules: [...UI, 'gi://Secret', 'gi://Soup'], dirs: ['app/', 'prefs/', 'shared/credentials/'] },
  prefs: { modules: SHELL_LIBS, dirs: ['app/', 'shell/'] },
  app: {
    modules: [...UI, ...SHELL_LIBS, 'resource:///'],
    dirs: ['shell/', 'prefs/'],
    files: ['extension.ts', 'prefs.ts'],
  },
  shared: {
    modules: [...UI, ...SHELL_LIBS, 'resource:///', 'gi://Soup'],
    dirs: ['app/', 'shell/', 'prefs/'],
    files: ['extension.ts', 'prefs.ts'],
  },
};

const IMPORT =
  /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

for (const file of sourceFiles) {
  const kind = area(file);
  if (kind === 'unknown') {
    violations.push(`${rel(file)}: source file outside extension.ts, prefs.ts, shell/, prefs/, app/ or shared/`);
    continue;
  }
  const rule = rules[kind];
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(IMPORT)) {
    const specifier = match[1] ?? match[2] ?? match[3];
    if (specifier.startsWith('.')) {
      if (!specifier.endsWith('.js')) violations.push(`${rel(file)}: relative import "${specifier}" must end in .js`);
      const target = path
        .relative(src, path.resolve(path.dirname(file), specifier))
        .split(path.sep)
        .join('/');
      if (rule.dirs.some((dir) => target.startsWith(dir))) {
        violations.push(`${rel(file)}: ${kind} code must not import ${target}`);
      }
      if ((rule.files ?? []).some((f) => target === f.replace(/\.ts$/, '.js'))) {
        violations.push(`${rel(file)}: ${kind} code must not import ${target}`);
      }
    } else if (rule.modules.some((m) => specifier.startsWith(m))) {
      violations.push(`${rel(file)}: ${kind} code must not import ${specifier}`);
    } else if (specifier.startsWith('@')) {
      violations.push(`${rel(file)}: import "${specifier}" is not available at runtime`);
    }
  }
}

// --- 5. D-Bus contract naming.
const dbus = fs.readFileSync(path.join(src, 'shared/dbus.ts'), 'utf8');
for (const [, name] of dbus.matchAll(/(?:APP_ID|OBJECT_PATH)\s*=\s*'([^']+)'/g)) {
  if (!/^\/?org[./]gnome[./]Shell[./]Extensions[./]/.test(name)) {
    violations.push(`src/shared/dbus.ts: D-Bus name "${name}" must start with org.gnome.Shell.Extensions`);
  }
}
if (/type="(?!s"|b")/.test(dbus)) {
  violations.push('src/shared/dbus.ts: the D-Bus contract may only use enumerated string or boolean values');
}

// --- 1 (cont.). dist must mirror src one file per module.
if (fs.existsSync(dist)) {
  const expected = new Set(sourceFiles.map((f) => path.relative(src, f).replace(/\.ts$/, '.js')));
  const actual = new Set(distFiles.map((f) => path.relative(dist, f)));
  for (const f of expected) if (!actual.has(f)) violations.push(`dist/${f}: missing compiled module`);
  for (const f of actual) if (!expected.has(f)) violations.push(`dist/${f}: has no src/ counterpart`);
  for (const required of ['extension.js', 'prefs.js', 'app/main.js', 'metadata.json']) {
    if (!fs.existsSync(path.join(dist, required))) violations.push(`dist/${required}: missing`);
  }
}

if (violations.length > 0) {
  console.error(`Architecture check failed with ${violations.length} violation(s):`);
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}
console.log(`Architecture check passed (${sourceFiles.length} source modules, ${distFiles.length} built modules).`);
