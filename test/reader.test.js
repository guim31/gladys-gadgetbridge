// -----------------------------------------------------------------------------
// The reader against a database built from the Gadgetbridge schema, with
// several families of watches (test/helpers/gadgetbridge-db.js), and the copy
// that makes any export readable (WAL header, read-only folder).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readExport, ReadError, windows } from '../src/reader.js';
import { createSource, SourceError } from '../src/source.js';
import { at, createGadgetbridgeDb, NOW, WATCHES } from './helpers/gadgetbridge-db.js';
import { writeExport } from './helpers/world.js';

const temp = () => mkdtempSync(join(tmpdir(), 'gb-reader-'));

function read(options = {}, now = NOW) {
  const path = join(temp(), 'Gadgetbridge');
  createGadgetbridgeDb(path, options);
  return readExport(path, { now });
}

const byName = (reading) => Object.fromEntries(reading.watches.map((watch) => [watch.name, watch]));

test('every family of watch gives its figures of the day', () => {
  const watches = byName(read());
  assert.deepEqual(Object.keys(watches), [
    'Amazfit Bip',
    'Bangle.js 2',
    'Pebble Time',
    'Xiaomi Smart Band 8',
  ]);
  const pick = ({ steps, heartRate, restingHeartRate, sleepMinutes, battery }) => ({
    steps,
    heartRate,
    restingHeartRate,
    sleepMinutes,
    battery,
  });
  assert.deepEqual(pick(watches['Amazfit Bip']), {
    steps: 3000,
    heartRate: 72,
    restingHeartRate: 58,
    sleepMinutes: 420,
    battery: 74,
  });
  assert.deepEqual(pick(watches['Xiaomi Smart Band 8']), {
    steps: 4200,
    heartRate: 66,
    restingHeartRate: 61,
    sleepMinutes: 431,
    battery: 55,
  });
  assert.deepEqual(pick(watches['Bangle.js 2']), {
    steps: 1800,
    heartRate: 70,
    restingHeartRate: null,
    sleepMinutes: 480,
    battery: null,
  });
  assert.deepEqual(pick(watches['Pebble Time']), {
    steps: 900,
    heartRate: null,
    restingHeartRate: null,
    sleepMinutes: null,
    battery: 40,
  });
  assert.equal(watches['Amazfit Bip'].lastData, at(18, '09:29') * 1000);
  assert.equal(watches['Amazfit Bip'].identifier, WATCHES.bip.identifier);
  assert.equal(watches['Amazfit Bip'].model, 'AMAZFITBIP');
});

test('headphones and other devices without health data are left out', () => {
  const identifiers = read().watches.map((watch) => watch.identifier);
  assert.ok(!identifiers.includes(WATCHES.headphones.identifier));
});

test('today starts at local midnight, in the time zone of Gladys', () => {
  const win = windows(NOW);
  assert.equal(win.dayStart, at(18, '00:00') * 1000);
  assert.equal(win.nightStart, at(17, '18:00') * 1000);
  assert.equal(win.nightEnd, NOW);
  // At 23:00 the night that ends today is over at noon.
  assert.equal(windows(at(18, '23:00') * 1000).nightEnd, at(18, '12:00') * 1000);
  // Just after midnight: a new day, yesterday's steps no longer count.
  const watches = byName(read({}, at(19, '00:05') * 1000));
  assert.equal(watches['Amazfit Bip'].steps, 0);
  assert.equal(watches['Xiaomi Smart Band 8'].steps, 0);
});

test('the Huami codes: low four bits, "no change" and "ignore" carry the previous kind', () => {
  // A night that starts on "no change" right after deep sleep the day before.
  const reading = read({
    edit(db) {
      db.prepare('DELETE FROM MI_BAND_ACTIVITY_SAMPLE WHERE TIMESTAMP < ?').run(at(18, '01:00'));
      db.prepare('INSERT INTO MI_BAND_ACTIVITY_SAMPLE VALUES (?, 1, 1, 0, 0, ?, 60)').run(
        at(17, '17:00'),
        0x5b, // deep sleep with high bits, before the window
      );
      db.prepare(
        'UPDATE MI_BAND_ACTIVITY_SAMPLE SET RAW_KIND = 0 WHERE TIMESTAMP BETWEEN ? AND ?',
      ).run(at(18, '01:00'), at(18, '02:59'));
    },
  });
  // From 01:00 (carried deep sleep) to 06:30.
  assert.equal(byName(reading)['Amazfit Bip'].sleepMinutes, 330);
});

test('the first Mi Band, with other activity codes, gives no sleep figure', () => {
  const reading = read({
    edit(db) {
      db.exec("UPDATE DEVICE SET TYPE_NAME = 'MIBAND' WHERE _id = 1");
    },
  });
  assert.equal(byName(reading)['Amazfit Bip'].sleepMinutes, null);
  assert.equal(byName(reading)['Amazfit Bip'].steps, 3000);
});

test('a watch that did not sync last night has no sleep figure, not zero', () => {
  const reading = read({
    edit(db) {
      db.prepare('DELETE FROM BANGLE_JSACTIVITY_SAMPLE WHERE TIMESTAMP < ?').run(at(18, '12:00'));
      db.prepare('DELETE FROM XIAOMI_SLEEP_TIME_SAMPLE').run();
      db.prepare(
        'INSERT INTO XIAOMI_SLEEP_TIME_SAMPLE VALUES (?, 2, 1, ?, 0, NULL, 0, 0, 0, 0, NULL)',
      ).run(at(17, '23:00') * 1000, at(18, '06:00') * 1000);
    },
  });
  const watches = byName(reading);
  assert.equal(watches['Bangle.js 2'], undefined, 'no sample at all: not a watch any more');
  // A session without total duration counts from bed time to wake-up.
  assert.equal(watches['Xiaomi Smart Band 8'].sleepMinutes, 420);
});

test('invalid heart rates (0, 255) and an old resting heart rate are ignored', () => {
  const reading = read({
    edit(db) {
      db.exec('UPDATE MI_BAND_ACTIVITY_SAMPLE SET HEART_RATE = 255');
      db.prepare('UPDATE HUAMI_HEART_RATE_RESTING_SAMPLE SET TIMESTAMP = TIMESTAMP - ?').run(
        10 * 24 * 3600 * 1000,
      );
    },
  });
  const bip = byName(reading)['Amazfit Bip'];
  assert.equal(bip.heartRate, null);
  assert.equal(bip.restingHeartRate, null);
});

test('an older export without TYPE_NAME nor ALIAS columns still reads', () => {
  const dir = temp();
  const path = join(dir, 'old.db');
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE "DEVICE" ("_id" INTEGER PRIMARY KEY AUTOINCREMENT ,"NAME" TEXT NOT NULL ,"MANUFACTURER" TEXT NOT NULL ,"IDENTIFIER" TEXT NOT NULL UNIQUE ,"TYPE" INTEGER NOT NULL ,"MODEL" TEXT);
    CREATE TABLE "MI_BAND_ACTIVITY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"RAW_INTENSITY" INTEGER NOT NULL ,"STEPS" INTEGER NOT NULL ,"RAW_KIND" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
    INSERT INTO DEVICE VALUES (1, 'Mi Band 3', 'Xiaomi', 'F0:00:00:00:00:09', 11, NULL);
  `);
  db.prepare('INSERT INTO MI_BAND_ACTIVITY_SAMPLE VALUES (?, 1, 1, 10, 42, 1, 61)').run(
    at(18, '08:00'),
  );
  db.close();
  const [watch] = readExport(path, { now: NOW }).watches;
  assert.equal(watch.name, 'Mi Band 3');
  assert.equal(watch.steps, 42);
  assert.equal(watch.heartRate, 61);
});

test('a file that is not SQLite, or not Gadgetbridge, is refused with its reason', () => {
  const dir = temp();
  writeFileSync(join(dir, 'export.zip'), 'PK\u0003\u0004 not a database');
  assert.throws(
    () => readExport(join(dir, 'export.zip'), { now: NOW }),
    (err) => err instanceof ReadError && err.kind === 'notSqlite',
  );
  const other = new DatabaseSync(join(dir, 'other.db'));
  other.exec('CREATE TABLE notes (id INTEGER)');
  other.close();
  assert.throws(
    () => readExport(join(dir, 'other.db'), { now: NOW }),
    (err) => err instanceof ReadError && err.kind === 'notGadgetbridge',
  );
});

test('an export in WAL mode, in a read-only folder, is read through a copy and left untouched', async (t) => {
  const dataDir = temp();
  const path = writeExport(dataDir, { wal: true });
  assert.equal(readFileSync(path)[18], 2, 'the fixture is in WAL mode');
  const before = readFileSync(path);
  chmodSync(path, 0o444);
  chmodSync(join(dataDir, 'gadgetbridge'), 0o555);
  t.after(() => chmodSync(join(dataDir, 'gadgetbridge'), 0o755));

  const source = createSource(dataDir);
  const located = await source.locate('');
  assert.equal(located.name, 'Gadgetbridge');
  const copy = await source.copy(located.path);
  assert.equal(readFileSync(copy)[18], 1, 'the copy uses the rollback journal');
  assert.equal(byName(readExport(copy, { now: NOW }))['Amazfit Bip'].steps, 3000);
  assert.deepEqual(readFileSync(path), before, 'the export is never modified');
});

test('the newest SQLite file of the folder is chosen, one sub-folder down too', async () => {
  const dataDir = temp();
  writeExport(dataDir, { name: 'old-export', mtime: NOW - 48 * 3600000 });
  writeExport(dataDir, { name: 'phone/Gadgetbridge', mtime: NOW - 3600000 });
  writeFileSync(join(dataDir, 'gadgetbridge', 'notes.txt'), 'x'.repeat(500));
  writeFileSync(join(dataDir, 'gadgetbridge', '.syncthing.Gadgetbridge.tmp'), 'SQLite format 3\0');
  const source = createSource(dataDir);
  assert.equal((await source.locate('')).name, 'phone/Gadgetbridge');
  assert.equal((await source.locate('old-export')).name, 'old-export');
  await assert.rejects(
    source.locate('missing'),
    (err) => err instanceof SourceError && err.kind === 'fileMissing',
  );
  await assert.rejects(
    createSource(temp()).locate(''),
    (err) => err instanceof SourceError && err.kind === 'noFile',
  );
});

test('Zepp OS Amazfit (extended samples): code 120 is sleep, 123 awake', () => {
  const reading = read({
    edit(db) {
      db.exec("UPDATE DEVICE SET TYPE_NAME = 'AMAZFITGTR4' WHERE _id = 1");
      db.exec('DELETE FROM MI_BAND_ACTIVITY_SAMPLE');
      const sample = db.prepare(
        'INSERT INTO HUAMI_EXTENDED_ACTIVITY_SAMPLE VALUES (?, 1, 1, 0, ?, ?, 60, NULL, NULL, NULL, NULL)',
      );
      for (let t = at(17, '22:00'); t < at(18, '09:00'); t += 60) {
        const kind =
          t < at(17, '23:00') ? 1 : t < at(18, '05:00') ? 120 : t < at(18, '06:00') ? 123 : 64;
        sample.run(t, kind === 64 ? 10 : 0, kind);
      }
    },
  });
  const bip = byName(reading)['Amazfit Bip'];
  assert.equal(bip.sleepMinutes, 360);
  assert.equal(bip.steps, 1800);
});

test('last night stays until the next one is over: no drop at midnight', () => {
  const night = (now) => byName(read({}, now))['Amazfit Bip'].sleepMinutes;
  assert.equal(night(at(18, '23:59') * 1000), 420);
  // 19 Nov 00:30 and 03:00: the user is awake, then asleep: still last night.
  const awakeThenAsleep = (now) =>
    byName(
      read(
        {
          edit(db) {
            const sample = db.prepare(
              'INSERT INTO MI_BAND_ACTIVITY_SAMPLE VALUES (?, 1, 1, 10, 0, ?, 60)',
            );
            for (let t = at(18, '09:30'); t < now / 1000; t += 60) {
              sample.run(t, t < at(19, '01:00') ? 1 : 9);
            }
          },
        },
        now,
      ),
    )['Amazfit Bip'].sleepMinutes;
  assert.equal(awakeThenAsleep(Date.parse('2026-11-19T00:30:00+01:00')), 420);
  assert.equal(awakeThenAsleep(Date.parse('2026-11-19T03:00:00+01:00')), 420);
  // The Xiaomi band: its session is written at the wake-up.
  assert.equal(
    byName(read({}, Date.parse('2026-11-19T03:00:00+01:00')))['Xiaomi Smart Band 8'].sleepMinutes,
    431,
  );
});

test('a heart rate or battery level days old is left out', () => {
  const later = byName(read({}, NOW + 4 * 24 * 3600 * 1000))['Amazfit Bip'];
  assert.equal(later.heartRate, null);
  assert.equal(later.battery, null);
  assert.equal(later.restingHeartRate, null);
});

test('an awakening in the night does not make the sleep figure flap', () => {
  const now = Date.parse('2026-11-19T02:30:00+01:00');
  const reading = read(
    {
      edit(db) {
        const sample = db.prepare(
          'INSERT INTO MI_BAND_ACTIVITY_SAMPLE VALUES (?, 1, 1, 10, 0, ?, 60)',
        );
        for (let t = at(18, '09:30'); t < now / 1000; t += 60) {
          const asleep = t >= at(18, '23:00') && t < Date.parse('2026-11-19T02:00:00+01:00') / 1000;
          sample.run(t, asleep ? 9 : 1);
        }
      },
    },
    now,
  );
  // Three hours asleep, then awake at 02:00: last night (7 h) stays until the morning.
  assert.equal(byName(reading)['Amazfit Bip'].sleepMinutes, 420);
});
