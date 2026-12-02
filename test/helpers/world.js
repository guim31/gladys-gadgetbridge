// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a temporary /data holding a
// Gadgetbridge export (test/helpers/gadgetbridge-db.js), and the integration
// wired on top through registerHandlers, on a fixed clock.
// -----------------------------------------------------------------------------

import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { EXPORT_FOLDER } from '../../src/source.js';
import { createGadgetbridgeDb, NOW } from './gadgetbridge-db.js';

// The integration logs its lifecycle; keep the test output readable
// (LOG_LEVEL is read on every log call). LOG_LEVEL=debug npm test shows them.
process.env.LOG_LEVEL ??= 'silent';

export const EXPORT_NAME = 'Gadgetbridge';

/** Let the promises started by a timer or a callback run to their end. */
export async function settle() {
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * Writes an export in the export folder of `dataDir`, dated `mtime` (ms).
 * @returns {string} its path
 */
export function writeExport(
  dataDir,
  { name = EXPORT_NAME, mtime = NOW - 30 * 60000, ...options } = {},
) {
  const folder = join(dataDir, EXPORT_FOLDER);
  const path = join(folder, name);
  mkdirSync(dirname(path), { recursive: true });
  // Written aside then renamed, as Syncthing and Nextcloud do.
  const next = `${path}.next`;
  rmSync(next, { force: true });
  createGadgetbridgeDb(next, options);
  utimesSync(next, mtime / 1000, mtime / 1000);
  renameSync(next, path);
  return path;
}

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config
 * @param {boolean} [options.withExport] put the default export in place
 * @param {boolean} [options.connect]
 * @param {boolean} [options.timers] run the check timer
 * @param {{ value: number }} [options.clock] a mutable clock
 * @param {string} [options.dataDir]
 */
export async function createWorld({
  config = {},
  withExport = true,
  connect = true,
  timers = false,
  clock = { value: NOW },
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-gadgetbridge-')),
} = {}) {
  if (withExport) {
    writeExport(dataDir);
  }
  const gladys = createFakeGladys({ config, devices: [] });
  const app = registerHandlers(gladys, { dataDir, timers, now: () => clock.value });
  const world = { gladys, app, dataDir, clock };
  if (connect) {
    await gladys.connect();
    await settle();
    await app.idle();
  }
  return world;
}

/** The user adds a published device in Discover (all of them by default). */
export async function addDevices(world, filter = () => true) {
  const devices = world.gladys.fake.discoveredDevices.filter(filter);
  for (const device of devices) {
    await world.gladys.fake.deviceCreated(device);
  }
  await settle();
  await world.app.idle();
  return devices;
}
