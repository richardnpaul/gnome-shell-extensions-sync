// End-to-end smoke test for the app process (Gate 5).
//
// Run through `npm run test:app`, which starts a private session bus. The real
// AppLauncher spawns dist/app/main.js with `gjs -m`, and the test checks the
// exported contract, a Save -> OperationFinished round trip, a clean Quit, a
// restart, and that the app quits when GNOME Shell goes away.
// This is test tooling: it never ships in the extension zip.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import { AppLauncher } from '../dist/shell/appLauncher.js';
import { APP_ID, INTERFACE_NAME, OBJECT_PATH } from '../dist/shared/dbus.js';
import { GSettingsStore } from '../dist/app/platform/gsettingsStore.js';

const TIMEOUT_SECONDS = 20;
const distPath = GLib.build_filenamev([GLib.get_current_dir(), 'dist']);
const loop = GLib.MainLoop.new(null, false);
const bus = Gio.DBus.session;
let failed = false;

const check = (condition, message) => {
  console.log(`${condition ? 'ok' : 'FAIL'} - ${message}`);
  if (!condition) failed = true;
};

const call = (name, path, iface, method, params, replyType) =>
  new Promise((resolve, reject) => {
    bus.call(
      name,
      path,
      iface,
      method,
      params,
      replyType ? new GLib.VariantType(replyType) : null,
      Gio.DBusCallFlags.NONE,
      -1,
      null,
      (connection, result) => {
        try {
          resolve(connection.call_finish(result));
        } catch (error) {
          reject(error);
        }
      },
    );
  });

const waitForSignal = () =>
  new Promise((resolve) => {
    const id = bus.signal_subscribe(
      APP_ID,
      INTERFACE_NAME,
      'OperationFinished',
      OBJECT_PATH,
      null,
      Gio.DBusSignalFlags.NONE,
      (_c, _sender, _path, _iface, _signal, parameters) => {
        bus.signal_unsubscribe(id);
        resolve(parameters.deepUnpack());
      },
    );
  });

// Real GLib/GSettings round trip (memory backend, system schemas).
function checkGSettingsStore() {
  const store = GSettingsStore.forDefaultSource();
  const base = '/org/gnome/desktop/interface/';
  store.load(
    base,
    [
      '[/]',
      "clock-format='12h'",
      'text-scaling-factor=1.25',
      'cursor-size=99999999999',
      "not-a-real-key='x'",
      "enable-animations='not a boolean'",
      '',
      '[../../../evil]',
      "x='y'",
    ].join('\n'),
  );
  const settings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
  check(settings.get_string('clock-format') === '12h', 'GSettingsStore writes a typed string value');
  check(settings.get_double('text-scaling-factor') === 1.25, 'GSettingsStore writes a typed double value');
  check(settings.get_user_value('cursor-size') === null, 'GSettingsStore rejects an out-of-range value');
  check(settings.get_user_value('enable-animations') === null, 'GSettingsStore rejects a wrongly typed value');

  const dump = store.dump(base);
  check(dump.includes('[/]') && dump.includes("clock-format='12h'"), 'GSettingsStore dumps in dconf keyfile format');
  check(dump.includes('text-scaling-factor=1.25'), 'GSettingsStore dumps user values');

  const media = '/org/gnome/settings-daemon/plugins/media-keys/';
  const custom = `${media}custom-keybindings/custom0/`;
  store.load(
    media,
    `[/]\ncustom-keybindings=['${custom}']\n\n[custom-keybindings/custom0]\nname='Term'\nbinding='<Super>t'\n`,
  );
  const child = new Gio.Settings({
    schema_id: 'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding',
    path: custom,
  });
  check(child.get_string('name') === 'Term', 'GSettingsStore restores listed custom keybindings');
  check(store.dump(media).includes('[custom-keybindings/custom0]'), 'GSettingsStore dumps custom keybindings');
}

const ownerOf = async (name) => {
  try {
    const [owner] = (
      await call(
        'org.freedesktop.DBus',
        '/org/freedesktop/DBus',
        'org.freedesktop.DBus',
        'GetNameOwner',
        new GLib.Variant('(s)', [name]),
        '(s)',
      )
    ).deepUnpack();
    return owner;
  } catch {
    return null;
  }
};

const pidOf = async (name) =>
  (
    await call(
      'org.freedesktop.DBus',
      '/org/freedesktop/DBus',
      'org.freedesktop.DBus',
      'GetConnectionUnixProcessID',
      new GLib.Variant('(s)', [name]),
      '(u)',
    )
  ).deepUnpack()[0];

const waitForNameGone = (name) =>
  new Promise((resolve) => {
    const id = Gio.bus_watch_name_on_connection(bus, name, Gio.BusNameWatcherFlags.NONE, null, () => {
      Gio.bus_unwatch_name(id);
      resolve();
    });
  });

const processGone = (pid) => !GLib.file_test(`/proc/${pid}`, GLib.FileTest.EXISTS);

const sleep = (ms) =>
  new Promise((resolve) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => resolve() ?? GLib.SOURCE_REMOVE));

async function main() {
  checkGSettingsStore();

  // Pretend to be GNOME Shell, so the app's "Shell went away" exit can be checked.
  const shellNameId = Gio.bus_own_name_on_connection(bus, 'org.gnome.Shell', Gio.BusNameOwnerFlags.NONE, null, null);

  const launcher = new AppLauncher(distPath);
  await launcher.start();
  const owner = await ownerOf(APP_ID);
  check(owner !== null, 'AppLauncher spawns the app and it owns its bus name');
  const pid = await pidOf(APP_ID);

  await launcher.start();
  check((await ownerOf(APP_ID)) === owner, 'a second start reuses the running app (unique application)');

  const [xml] = (
    await call(APP_ID, OBJECT_PATH, 'org.freedesktop.DBus.Introspectable', 'Introspect', null, '(s)')
  ).deepUnpack();
  check(xml.includes(`<interface name="${INTERFACE_NAME}">`), 'app exports the ExtensionsSync interface');
  for (const method of ['Save', 'Read', 'Quit']) {
    check(
      xml.includes(`<method name="${method}">`) || xml.includes(`<method name="${method}"/>`),
      `interface has ${method}`,
    );
  }

  const [busy] = (
    await call(
      APP_ID,
      OBJECT_PATH,
      'org.freedesktop.DBus.Properties',
      'Get',
      new GLib.Variant('(ss)', [INTERFACE_NAME, 'Busy']),
      '(v)',
    )
  ).deepUnpack();
  check(busy.deepUnpack() === false, 'Busy is false when idle');

  // Without a keyring or a Shell API, Save fails cleanly and reports an enumerated status.
  const finished = waitForSignal();
  await call(APP_ID, OBJECT_PATH, INTERFACE_NAME, 'Save', null, null);
  const [operation, result] = await finished;
  check(
    operation === 'save' && ['success', 'failure'].includes(result),
    `Save reports OperationFinished(save, ${result})`,
  );

  const gone = waitForNameGone(APP_ID);
  launcher.stop();
  await gone;
  await sleep(200);
  check(processGone(pid), 'stop() makes the app quit and its process exit');

  const again = new AppLauncher(distPath);
  await again.start();
  check((await ownerOf(APP_ID)) !== null, 'a new launcher (re-enable) starts the app again');
  const secondPid = await pidOf(APP_ID);

  const orphanGone = waitForNameGone(APP_ID);
  Gio.bus_unown_name(shellNameId);
  await orphanGone;
  await sleep(200);
  check(processGone(secondPid), 'the app quits by itself when GNOME Shell goes away');
  again.stop();
}

const timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TIMEOUT_SECONDS, () => {
  check(false, `finished within ${TIMEOUT_SECONDS}s`);
  loop.quit();
  return GLib.SOURCE_REMOVE;
});

main()
  .catch((error) => check(false, `unexpected error: ${error}`))
  .finally(() => {
    GLib.Source.remove(timeout);
    loop.quit();
  });
loop.run();
System.exit(failed ? 1 : 0);
