// -----------------------------------------------------------------------------
// Where the Gadgetbridge export is, and a private copy of it to read.
//
// Gladys mounts a single folder of its host in the container, as /data, and
// no other path can be chosen: the export goes in /data/gadgetbridge (on the
// host, with a standard installation:
// /var/lib/gladysassistant/external-integrations/ext-guim31-gladys-gadgetbridge/gadgetbridge),
// put there by Syncthing, Nextcloud, a Samba share or a mount.
//
// The export is never opened in place: it is copied, then the copy is read.
// So a file being synced is never read half written, the export folder may
// be read-only, and an export taken in WAL mode opens without its `-wal`
// file (the copy's header is switched to the rollback journal: the export of
// Gadgetbridge is a single file, a WAL file never comes with it).
// -----------------------------------------------------------------------------

import { chmod, copyFile, mkdir, open, readdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const EXPORT_FOLDER = 'gadgetbridge';
const CACHE_FOLDER = 'cache';
const COPY = 'export-copy.db';
const SQLITE_MAGIC = 'SQLite format 3\0';

export class SourceError extends Error {
  /** @param {'noFile'|'fileMissing'|'unreadable'} kind */
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/**
 * @param {string} dataDir /data
 */
export function createSource(dataDir) {
  const folder = join(dataDir, EXPORT_FOLDER);
  const cache = join(dataDir, CACHE_FOLDER);

  return {
    folder,

    /** Creates the export folder, so the user finds it on the host. */
    async prepare() {
      await mkdir(folder, { recursive: true });
    },

    /**
     * The export to read: the file named in the configuration, or else the
     * newest SQLite file of the folder (sub-folders one level down too:
     * Syncthing and Nextcloud often sync a whole folder).
     * @param {string} file relative to the export folder, '' for automatic
     * @returns {Promise<{ path: string, name: string, size: number, mtimeMs: number }>}
     */
    async locate(file) {
      if (file) {
        const path = join(folder, file);
        const info = await stat(path).catch(() => null);
        if (!info?.isFile()) {
          throw new SourceError('fileMissing', `the file ${file} is not in the export folder`);
        }
        return { path, name: file, size: info.size, mtimeMs: info.mtimeMs };
      }
      const candidates = [];
      for (const name of await list(folder)) {
        const path = join(folder, name);
        const info = await stat(path).catch(() => null);
        if (info?.isDirectory()) {
          for (const inner of await list(path)) {
            candidates.push(`${name}/${inner}`);
          }
        } else if (info?.isFile()) {
          candidates.push(name);
        }
      }
      let best = null;
      for (const name of candidates) {
        const path = join(folder, name);
        const info = await stat(path).catch(() => null);
        if (!info?.isFile() || info.size < 100 || !(await isSqlite(path))) {
          continue;
        }
        if (!best || info.mtimeMs > best.mtimeMs) {
          best = { path, name, size: info.size, mtimeMs: info.mtimeMs };
        }
      }
      if (!best) {
        throw new SourceError('noFile', 'no SQLite file in the export folder');
      }
      return best;
    },

    /**
     * A private copy of the export, ready to be opened read-only.
     * @param {string} path
     * @returns {Promise<string>} the path of the copy
     */
    async copy(path) {
      await mkdir(cache, { recursive: true });
      const target = join(cache, COPY);
      const tmp = `${target}.tmp`;
      try {
        await copyFile(path, tmp);
        // The copy keeps the mode of the export, often read-only: make it ours.
        await chmod(tmp, 0o600);
      } catch (err) {
        throw new SourceError(
          'unreadable',
          `the export cannot be read (${err.code ?? err.message})`,
        );
      }
      const handle = await open(tmp, 'r+');
      try {
        const header = Buffer.alloc(20);
        await handle.read(header, 0, 20, 0);
        // Bytes 18 and 19: file format write/read version, 2 = WAL.
        if (
          header.toString('latin1', 0, 16) === SQLITE_MAGIC &&
          (header[18] === 2 || header[19] === 2)
        ) {
          await handle.write(Buffer.from([1, 1]), 0, 2, 18);
        }
      } finally {
        await handle.close();
      }
      await rename(tmp, target);
      return target;
    },
  };
}

async function list(folder) {
  try {
    return (await readdir(folder)).filter((name) => !name.startsWith('.'));
  } catch {
    return [];
  }
}

async function isSqlite(path) {
  let handle;
  try {
    handle = await open(path, 'r');
    const header = Buffer.alloc(16);
    await handle.read(header, 0, 16, 0);
    return header.toString('latin1') === SQLITE_MAGIC;
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}
