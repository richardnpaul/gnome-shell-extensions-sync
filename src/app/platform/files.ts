/** Promise wrappers for the asynchronous Gio.File operations used by the app. */
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const readFile = (file: Gio.File): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    file.load_contents_async(null, (_source, result) => {
      try {
        resolve(file.load_contents_finish(result)[1]);
      } catch (error) {
        reject(error);
      }
    });
  });

export const writeFile = (
  file: Gio.File,
  contents: Uint8Array,
  flags: Gio.FileCreateFlags = Gio.FileCreateFlags.NONE,
): Promise<void> =>
  new Promise((resolve, reject) => {
    file.replace_contents_bytes_async(new GLib.Bytes(contents), null, false, flags, null, (_source, result) => {
      try {
        file.replace_contents_finish(result);
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });

export const fileSize = (file: Gio.File): Promise<number> =>
  new Promise((resolve, reject) => {
    file.query_info_async(
      Gio.FILE_ATTRIBUTE_STANDARD_SIZE,
      Gio.FileQueryInfoFlags.NONE,
      GLib.PRIORITY_DEFAULT,
      null,
      (_source, result) => {
        try {
          resolve(file.query_info_finish(result).get_size());
        } catch (error) {
          reject(error);
        }
      },
    );
  });
