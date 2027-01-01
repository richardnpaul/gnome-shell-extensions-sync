// The system tools each npm script needs, in one place.
//
//   node scripts/prerequisites.mjs [group...]   check the groups (default: all); exit 1 if anything is missing
//   node scripts/prerequisites.mjs --apt [group...]   print the Debian/Ubuntu packages (used by CI)
//
// npm runs the check before `build`, `test:app`, `test:prefs` and
// `translations:extract`, so a missing tool is reported by name, with the
// package to install, instead of failing halfway through. The README's
// install command and the CI clean-build job are both checked against this
// list (tests/scripts/prerequisites.test.ts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Each entry is a program on PATH, a GObject typelib, or a file. `apt` is the Debian/Ubuntu package. */
export const REQUIREMENTS = {
  build: [
    { tool: 'glib-compile-schemas', apt: 'libglib2.0-bin' },
    { tool: 'msgfmt', apt: 'gettext' },
    { tool: 'zip', apt: 'zip' },
  ],
  'test:app': [
    { tool: 'gjs', apt: 'gjs' },
    { tool: 'dbus-run-session', apt: 'dbus' },
    { typelib: 'Soup-3.0', apt: 'gir1.2-soup-3.0' },
    { typelib: 'Secret-1', apt: 'gir1.2-secret-1' },
    {
      file: '/usr/share/glib-2.0/schemas/org.gnome.desktop.interface.gschema.xml',
      apt: 'gsettings-desktop-schemas',
    },
  ],
  'test:prefs': [
    { tool: 'gjs', apt: 'gjs' },
    { tool: 'xvfb-run', apt: 'xvfb' },
    { typelib: 'Gtk-4.0', apt: 'gir1.2-gtk-4.0' },
    { typelib: 'Adw-1', apt: 'gir1.2-adw-1' },
    { file: '/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource', apt: 'gnome-shell' },
  ],
  translations: [{ tool: 'xgettext', apt: 'gettext' }],
};

export const GROUPS = Object.keys(REQUIREMENTS);

const describe = (item) => item.tool ?? (item.typelib ? `${item.typelib} typelib` : item.file);

/** Directories searched for typelibs: GI_TYPELIB_PATH, then the usual system locations. */
export const typelibDirs = (env = process.env, exists = fs.existsSync, list = fs.readdirSync) => {
  const dirs = (env.GI_TYPELIB_PATH ?? '').split(':').filter(Boolean);
  for (const base of ['/usr/lib', '/usr/lib64', '/usr/local/lib', '/usr/local/lib64']) {
    if (!exists(base)) continue;
    dirs.push(path.join(base, 'girepository-1.0'));
    // Debian/Ubuntu multiarch, e.g. /usr/lib/x86_64-linux-gnu/girepository-1.0
    for (const entry of list(base)) {
      if (entry.includes('-linux-')) dirs.push(path.join(base, entry, 'girepository-1.0'));
    }
  }
  return dirs;
};

/** The requirements of `groups` that are not satisfied, without duplicates. */
export const findMissing = (groups, { env = process.env, exists = fs.existsSync, list = fs.readdirSync } = {}) => {
  const pathDirs = (env.PATH ?? '').split(':').filter(Boolean);
  const giDirs = typelibDirs(env, exists, list);
  const seen = new Set();
  const missing = [];
  for (const group of groups) {
    for (const item of REQUIREMENTS[group]) {
      const key = describe(item);
      if (seen.has(key)) continue;
      seen.add(key);
      const found = item.tool
        ? pathDirs.some((dir) => exists(path.join(dir, item.tool)))
        : item.typelib
          ? giDirs.some((dir) => exists(path.join(dir, `${item.typelib}.typelib`)))
          : exists(item.file);
      if (!found) missing.push({ ...item, group });
    }
  }
  return missing;
};

/** Debian/Ubuntu packages for `groups`, sorted and without duplicates. */
export const aptPackages = (groups = GROUPS) =>
  [...new Set(groups.flatMap((g) => REQUIREMENTS[g].map((i) => i.apt)))].sort();

export const report = (missing) =>
  [
    'Missing system prerequisites:',
    ...missing.map((item) => `  - ${describe(item)} (needed by ${item.group}; Debian/Ubuntu package: ${item.apt})`),
    '',
    'On Debian/Ubuntu:',
    `  sudo apt install ${[...new Set(missing.map((item) => item.apt))].join(' ')}`,
    'On other distributions, install the packages that provide the items above',
    '(for example `dnf provides */msgfmt` on Fedora, `pacman -F msgfmt` on Arch).',
  ].join('\n');

const parseGroups = (args) => {
  const unknown = args.filter((arg) => !GROUPS.includes(arg));
  if (unknown.length) throw new Error(`unknown group(s): ${unknown.join(', ')}; expected ${GROUPS.join(', ')}`);
  return args.length ? args : GROUPS;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--apt') {
    console.log(aptPackages(parseGroups(args.slice(1))).join(' '));
  } else {
    const groups = parseGroups(args);
    const missing = findMissing(groups);
    if (missing.length) {
      console.error(report(missing));
      process.exit(1);
    }
    console.log(`All system prerequisites found (${groups.join(', ')}).`);
  }
}
