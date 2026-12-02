// -----------------------------------------------------------------------------
// Builds a Gadgetbridge database for the tests, following the schema the app
// generates (GBDaoGenerator.java, schema 164, greenDAO naming: upper snake
// case tables and columns, `_id` primary keys, activity samples keyed by
// TIMESTAMP in seconds, "time samples" in milliseconds). Written from the
// schema, no data copied from a real export: every identifier is invented.
//
// The default world, read at 2026-11-18 09:30 in Europe/Paris:
//   1 Amazfit Bip (Huami codes)      steps 3 000, HR 72, resting 58, sleep 7 h, battery 74
//   2 Xiaomi Smart Band 8            steps 4 200, HR 66, resting 61, sleep 431 min, battery 55
//   3 Bangle.js 2 (10-min samples)   steps 1 800, HR 70, sleep 8 h, no resting, no battery
//   4 Pebble Time (no activity kind) steps 900, no HR, no sleep, battery 40
//   5 headphones (battery only)      not a watch: left out
// -----------------------------------------------------------------------------

import { DatabaseSync } from 'node:sqlite';

process.env.TZ = 'Europe/Paris';

/** The clock of the tests: Wednesday 18 November 2026, 09:30 in Paris. */
export const NOW = Date.parse('2026-11-18T09:30:00+01:00');

/** Seconds of a local Paris time on 17 or 18 November 2026. */
export const at = (day, time) => Date.parse(`2026-11-${day}T${time}:00+01:00`) / 1000;

export const WATCHES = {
  bip: { id: 1, identifier: 'F0:00:00:00:00:01', name: 'Amazfit Bip' },
  band: { id: 2, identifier: 'F0:00:00:00:00:02', name: 'Xiaomi Smart Band 8' },
  bangle: { id: 3, identifier: 'F0:00:00:00:00:03', name: 'Bangle.js 2' },
  pebble: { id: 4, identifier: 'F0:00:00:00:00:04', name: 'Pebble Time' },
  headphones: { id: 5, identifier: 'F0:00:00:00:00:05', name: 'WH-1000XM4' },
};

const SCHEMA = `
CREATE TABLE "USER" ("_id" INTEGER PRIMARY KEY AUTOINCREMENT ,"NAME" TEXT NOT NULL ,"BIRTHDAY" INTEGER NOT NULL ,"GENDER" INTEGER NOT NULL );
CREATE TABLE "DEVICE" ("_id" INTEGER PRIMARY KEY AUTOINCREMENT ,"NAME" TEXT NOT NULL ,"MANUFACTURER" TEXT NOT NULL ,"IDENTIFIER" TEXT NOT NULL UNIQUE ,"TYPE" INTEGER NOT NULL ,"TYPE_NAME" TEXT NOT NULL ,"MODEL" TEXT,"ALIAS" TEXT,"PARENT_FOLDER" TEXT);
CREATE TABLE "DEVICE_ATTRIBUTES" ("_id" INTEGER PRIMARY KEY AUTOINCREMENT ,"FIRMWARE_VERSION1" TEXT NOT NULL ,"FIRMWARE_VERSION2" TEXT,"VALID_FROM_UTC" INTEGER,"VALID_TO_UTC" INTEGER,"DEVICE_ID" INTEGER NOT NULL ,"VOLATILE_IDENTIFIER" TEXT);
CREATE TABLE "BATTERY_LEVEL" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"LEVEL" INTEGER NOT NULL ,"BATTERY_INDEX" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID" ,"BATTERY_INDEX") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "MI_BAND_ACTIVITY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"RAW_INTENSITY" INTEGER NOT NULL ,"STEPS" INTEGER NOT NULL ,"RAW_KIND" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "HUAMI_EXTENDED_ACTIVITY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"RAW_INTENSITY" INTEGER NOT NULL ,"STEPS" INTEGER NOT NULL ,"RAW_KIND" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,"UNKNOWN1" INTEGER,"SLEEP" INTEGER,"DEEP_SLEEP" INTEGER,"REM_SLEEP" INTEGER,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "HUAMI_HEART_RATE_RESTING_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"UTC_OFFSET" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "XIAOMI_ACTIVITY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"RAW_INTENSITY" INTEGER NOT NULL ,"STEPS" INTEGER NOT NULL ,"RAW_KIND" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,"STRESS" INTEGER,"SPO2" INTEGER,"DISTANCE_CM" INTEGER NOT NULL ,"ACTIVE_CALORIES" INTEGER NOT NULL ,"ENERGY" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "XIAOMI_SLEEP_TIME_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"WAKEUP_TIME" INTEGER,"IS_AWAKE" INTEGER,"TOTAL_DURATION" INTEGER,"DEEP_SLEEP_DURATION" INTEGER,"LIGHT_SLEEP_DURATION" INTEGER,"REM_SLEEP_DURATION" INTEGER,"AWAKE_DURATION" INTEGER,"INTO_BED_TIME" INTEGER,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "XIAOMI_DAILY_SUMMARY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"TIMEZONE" INTEGER,"STEPS" INTEGER,"HR_RESTING" INTEGER,"HR_MAX" INTEGER,"HR_MAX_TS" INTEGER,"HR_MIN" INTEGER,"HR_MIN_TS" INTEGER,"HR_AVG" INTEGER,"STRESS_AVG" INTEGER,"STRESS_MAX" INTEGER,"STRESS_MIN" INTEGER,"STANDING" INTEGER,"CALORIES" INTEGER,"SPO2_MAX" INTEGER,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "BANGLE_JSACTIVITY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"RAW_INTENSITY" INTEGER NOT NULL ,"STEPS" INTEGER NOT NULL ,"RAW_KIND" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "PEBBLE_HEALTH_ACTIVITY_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"RAW_PEBBLE_HEALTH_DATA" BLOB,"RAW_INTENSITY" INTEGER NOT NULL ,"STEPS" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "GARMIN_HEART_RATE_RESTING_SAMPLE" ("TIMESTAMP" INTEGER NOT NULL ,"DEVICE_ID" INTEGER NOT NULL ,"USER_ID" INTEGER NOT NULL ,"HEART_RATE" INTEGER NOT NULL ,PRIMARY KEY ("TIMESTAMP" ,"DEVICE_ID") ON CONFLICT REPLACE) WITHOUT ROWID;
CREATE TABLE "android_metadata" (locale TEXT);
`;

/** Minutes from `from` to `to` (seconds), every `step` seconds. */
function* range(from, to, step = 60) {
  for (let t = from; t < to; t += step) {
    yield t;
  }
}

/**
 * Writes the default world into a new database file.
 * @param {string} path
 * @param {{ wal?: boolean, edit?: (db: DatabaseSync) => void }} [options]
 */
export function createGadgetbridgeDb(path, { wal = false, edit } = {}) {
  const db = new DatabaseSync(path);
  if (wal) {
    db.exec('PRAGMA journal_mode = WAL');
  }
  db.exec(SCHEMA);
  db.exec('BEGIN'); // one transaction: a few hundred ms instead of one sync per row
  db.exec("INSERT INTO android_metadata VALUES ('fr_FR')");
  db.prepare('INSERT INTO USER (NAME, BIRTHDAY, GENDER) VALUES (?, ?, ?)').run(
    'gadgetbridge-user',
    0,
    2,
  );
  const device = db.prepare(
    'INSERT INTO DEVICE (_id, NAME, MANUFACTURER, IDENTIFIER, TYPE, TYPE_NAME, MODEL, ALIAS) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  device.run(
    1,
    'Amazfit Bip Watch',
    'Huami',
    WATCHES.bip.identifier,
    13,
    'AMAZFITBIP',
    null,
    'Amazfit Bip',
  );
  device.run(2, 'Xiaomi Smart Band 8', 'Xiaomi', WATCHES.band.identifier, 0, 'MIBAND8', null, null);
  device.run(3, 'Bangle.js 2', 'Espruino', WATCHES.bangle.identifier, 0, 'BANGLEJS', null, '');
  device.run(4, 'Pebble Time', 'Pebble', WATCHES.pebble.identifier, 1, 'PEBBLE', null, null);
  device.run(
    5,
    'WH-1000XM4',
    'Sony',
    WATCHES.headphones.identifier,
    0,
    'SONY_WH_1000XM4',
    null,
    null,
  );

  const battery = db.prepare('INSERT INTO BATTERY_LEVEL VALUES (?, ?, ?, ?)');
  battery.run(at(17, '20:00'), 1, 80, 0);
  battery.run(at(18, '09:00'), 1, 74, 0);
  battery.run(at(18, '08:00'), 2, 55, 0);
  battery.run(at(18, '08:00'), 2, 12, 1); // a second battery (a case): not the watch
  battery.run(at(18, '07:00'), 4, 40, 0);
  battery.run(at(18, '09:10'), 5, 90, 0);

  // 1. Amazfit Bip: one sample a minute, Huami activity codes.
  const huami = db.prepare('INSERT INTO MI_BAND_ACTIVITY_SAMPLE VALUES (?, 1, 1, 30, ?, ?, ?)');
  for (const t of range(at(17, '23:00'), at(18, '09:30'))) {
    let kind = 1;
    let steps = 0;
    let hr = 60;
    if (t < at(17, '23:30')) {
      kind = 0x11; // activity with high bits set: read as 1 on the low four bits
      steps = 5; // yesterday: not today's steps
    } else if (t < at(18, '03:00')) {
      kind = ((t - at(17, '23:30')) / 60) % 2 === 0 ? 9 : 0; // light sleep, "no change" every other minute
    } else if (t < at(18, '05:00')) {
      kind = (t / 60) % 3 === 0 ? 10 : 11; // deep sleep, "ignore" now and then
    } else if (t < at(18, '06:30')) {
      kind = 9;
    } else if (t >= at(18, '07:00')) {
      steps = 20; // 150 minutes of walk: 3 000 steps
    }
    if (t === at(18, '09:28')) hr = 72;
    if (t === at(18, '09:29')) hr = 255; // no reading
    huami.run(t, steps, kind, hr);
  }
  db.prepare('INSERT INTO HUAMI_HEART_RATE_RESTING_SAMPLE VALUES (?, 1, 1, 60, ?)').run(
    at(18, '00:00') * 1000,
    58,
  );
  db.prepare('INSERT INTO HUAMI_HEART_RATE_RESTING_SAMPLE VALUES (?, 1, 1, 60, ?)').run(
    at(17, '00:00') * 1000,
    57,
  );

  // 2. Xiaomi Smart Band 8: sleep sessions and daily summaries of its own.
  const xiaomi = db.prepare(
    'INSERT INTO XIAOMI_ACTIVITY_SAMPLE VALUES (?, 2, 1, 20, ?, 1, ?, NULL, NULL, 0, 0, 0)',
  );
  for (const t of range(at(18, '07:00'), at(18, '08:00'))) {
    xiaomi.run(t, 70, t === at(18, '07:59') ? 66 : 64);
  }
  const sleep = db.prepare(
    'INSERT INTO XIAOMI_SLEEP_TIME_SAMPLE VALUES (?, 2, 1, ?, 0, ?, 90, 250, 91, 15, NULL)',
  );
  sleep.run(at(16, '23:00') * 1000, at(17, '07:00') * 1000, 440); // the night before: not this one
  sleep.run(at(17, '23:12') * 1000, at(18, '06:48') * 1000, 431);
  db.prepare(
    'INSERT INTO XIAOMI_DAILY_SUMMARY_SAMPLE (TIMESTAMP, DEVICE_ID, USER_ID, TIMEZONE, STEPS, HR_RESTING) VALUES (?, 2, 1, 4, ?, ?)',
  ).run(at(18, '00:00') * 1000, 4200, 61);

  // 3. Bangle.js 2: a sample every 10 minutes, Gadgetbridge activity kinds.
  const bangle = db.prepare('INSERT INTO BANGLE_JSACTIVITY_SAMPLE VALUES (?, 3, 1, 10, ?, ?, ?)');
  for (const t of range(at(17, '21:00'), at(18, '09:30'), 600)) {
    let kind = 1;
    let steps = 0;
    if (t >= at(17, '22:00') && t < at(18, '06:00')) {
      kind = t < at(18, '02:00') ? 2 : 4; // light, then deep sleep
    } else if (t >= at(18, '06:00')) {
      steps = 100; // 18 samples from 06:30: 1 800 steps (06:00-06:20 below)
    }
    if (t >= at(18, '06:00') && t < at(18, '06:30')) {
      steps = 0;
    }
    bangle.run(t, steps, kind, t === at(18, '09:20') ? 70 : 0);
  }

  // 4. Pebble Time: steps only (its sleep lives in an overlay table).
  const pebble = db.prepare(
    'INSERT INTO PEBBLE_HEALTH_ACTIVITY_SAMPLE VALUES (?, 4, 1, NULL, 10, ?, 0)',
  );
  for (const t of range(at(18, '06:00'), at(18, '07:00'))) {
    pebble.run(t, 15);
  }

  edit?.(db);
  db.exec('COMMIT');
  db.close();
}
