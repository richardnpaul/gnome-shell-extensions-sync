import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error -- plain ESM build script without type declarations
import { GROUPS, REQUIREMENTS, aptPackages, findMissing, report, typelibDirs } from '../../scripts/prerequisites.mjs';

const root = path.resolve(__dirname, '../..');

/** A fake file system: `present` lists the paths that exist. */
const fakeFs = (present: string[], dirs: Record<string, string[]> = {}) => ({
  exists: (p: string) => present.includes(p) || p in dirs,
  list: (p: string) => dirs[p] ?? [],
});

const everything = () => {
  const present: string[] = [];
  for (const group of GROUPS) {
    for (const item of REQUIREMENTS[group]) {
      if (item.tool) present.push(`/usr/bin/${item.tool}`);
      if (item.typelib) present.push(`/usr/lib/x86_64-linux-gnu/girepository-1.0/${item.typelib}.typelib`);
      if (item.file) present.push(item.file);
    }
  }
  return fakeFs(present, { '/usr/lib': ['x86_64-linux-gnu', 'python3'] });
};

describe('scripts/prerequisites', () => {
  it('reports nothing missing when every tool, typelib and file exists', () => {
    expect(findMissing(GROUPS, { env: { PATH: '/usr/local/bin:/usr/bin' }, ...everything() })).toEqual([]);
  });

  it('names a missing msgfmt for the build, with its package', () => {
    const fs = everything();
    const missing = findMissing(['build'], {
      env: { PATH: '/usr/bin' },
      exists: (p: string) => p !== '/usr/bin/msgfmt' && fs.exists(p),
      list: fs.list,
    });
    expect(missing).toEqual([{ tool: 'msgfmt', apt: 'gettext', group: 'build' }]);
    expect(report(missing)).toContain('  - msgfmt (needed by build; Debian/Ubuntu package: gettext)');
    expect(report(missing)).toContain('  sudo apt install gettext');
  });

  it('only checks the requested groups', () => {
    const missing = findMissing(['translations'], { env: { PATH: '' }, ...fakeFs([]) });
    expect(missing.map((item: { tool: string }) => item.tool)).toEqual(['xgettext']);
  });

  it('reports a requirement shared by several groups once', () => {
    const missing = findMissing(['test:app', 'test:prefs'], { env: { PATH: '' }, ...fakeFs([]) });
    expect(missing.filter((item: { tool?: string }) => item.tool === 'gjs')).toHaveLength(1);
  });

  it('finds typelibs through GI_TYPELIB_PATH, plain and multiarch library directories', () => {
    const { exists, list } = fakeFs([], { '/usr/lib': ['aarch64-linux-gnu', 'node_modules'], '/usr/lib64': [] });
    expect(typelibDirs({ GI_TYPELIB_PATH: '/opt/gi:/usr/lib/gnome-shell/girepository-1.0' }, exists, list)).toEqual([
      '/opt/gi',
      '/usr/lib/gnome-shell/girepository-1.0',
      '/usr/lib/girepository-1.0',
      '/usr/lib/aarch64-linux-gnu/girepository-1.0',
      '/usr/lib64/girepository-1.0',
    ]);
  });

  it('keeps the README install command identical to the list', () => {
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    expect(readme).toContain(`sudo apt install ${aptPackages().join(' ')}\n`);
    expect(readme).toContain(`sudo apt install ${aptPackages(['build']).join(' ')}\``);
  });

  it('installs exactly the list in the CI clean-build job', () => {
    const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toContain('sudo apt-get install -y --no-install-recommends $(node scripts/prerequisites.mjs --apt)');
  });
});
