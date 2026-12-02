// -----------------------------------------------------------------------------
// Reads a copy of the Gadgetbridge database (src/source.js makes it) and
// returns, for each watch or band, the figures of the day. Read-only: the
// database is opened with `readOnly`, never written.
//
// The schema is the one Gadgetbridge generates with greenDAO
// (GBDaoGenerator.java): one table per device family, names in upper snake
// case (`MiBandActivitySample` → `MI_BAND_ACTIVITY_SAMPLE`). Rather than a
// list of families, the reader looks for what they share:
//
// - steps and heart rate: every `*_ACTIVITY_SAMPLE` table with `TIMESTAMP`
//   (seconds), `DEVICE_ID` and `STEPS` (about 37 families: Mi Band and
//   Amazfit, Xiaomi, Huawei, Garmin, Pebble, Bangle.js, PineTime, Fossil…).
//   A device writes in one of them: the one with its latest sample is used.
//   Steps of the day = the sum of the samples since local midnight, as the
//   Gadgetbridge app counts them. Some families also store heart rate in
//   their own `*_HEART_RATE_SAMPLE` tables (milliseconds): read too.
// - resting heart rate: `*_HEART_RATE_RESTING_SAMPLE` (Huami, Garmin) and the
//   daily summary of the Xiaomi protocol (`XIAOMI_DAILY_SUMMARY_SAMPLE`).
// - sleep of the night: the sleep sessions of the Xiaomi protocol
//   (`XIAOMI_SLEEP_TIME_SAMPLE`, durations in minutes), or the minutes whose
//   activity kind is sleep for the families where that kind can be read
//   without the app's own analysis: Mi Band 2 and later / Amazfit (Huami
//   codes) and Bangle.js / PineTime (Gadgetbridge's own codes). Other
//   families: no sleep figure, never a wrong one.
// - battery: `BATTERY_LEVEL`, the main battery (index 0).
// -----------------------------------------------------------------------------

import { DatabaseSync } from 'node:sqlite';

// Plausible beats per minute: Gadgetbridge stores 0, 255 or -1 when the
// sensor gave nothing.
const HEART_RATE_MIN = 25;
const HEART_RATE_MAX = 250;
const RESTING_MAX = 200;
// A resting heart rate older than this is not "the" resting heart rate.
const RESTING_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
// Past these ages a heart rate or a battery level is no longer "the current
// one" (a watch left in a drawer): left out rather than republished as fresh.
const HEART_RATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const BATTERY_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
// A sample covers the time until the next one, at most this long (a gap
// means the watch was off the wrist or out of range).
const SAMPLE_MAX_SECONDS = 15 * 60;
const SAMPLE_DEFAULT_SECONDS = 60;

// Activity kinds that mean asleep, per family of table.
// Huami (HuamiConst): 9 light sleep, 11 deep sleep, read on the low four bits;
// 0 (no change) and 10 (ignore) carry the previous kind on.
const HUAMI = { sleep: new Set([9, 11]), carry: new Set([0, 10]), mask: 0xf };
// Gadgetbridge's ActivityKind codes: light, deep, REM (awake excluded).
const ACTIVITY_KIND = { sleep: new Set([0x2, 0x4, 0x01000000]), carry: new Set(), mask: null };
// Zepp OS Amazfit (HuamiExtendedSampleProvider): 120 sleep, 121-122 deep and
// REM when the app refined them; 123 is awake.
const HUAMI_EXTENDED = { sleep: new Set([120, 121, 122]), carry: new Set(), mask: null };
const SLEEP_KINDS = {
  MI_BAND_ACTIVITY_SAMPLE: HUAMI,
  HUAMI_EXTENDED_ACTIVITY_SAMPLE: HUAMI_EXTENDED,
  BANGLE_JSACTIVITY_SAMPLE: ACTIVITY_KIND,
  PINE_TIME_ACTIVITY_SAMPLE: ACTIVITY_KIND,
};
// The first Mi Band shares MI_BAND_ACTIVITY_SAMPLE with other codes (4, 5).
const SLEEP_EXCLUDED_TYPES = new Set(['MIBAND']);

export class ReadError extends Error {
  /** @param {'notSqlite'|'notGadgetbridge'|'corrupt'} kind */
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

const SAFE_NAME = /^[A-Z0-9_]+$/;

/**
 * Local time windows of `now`, in the time zone of the process (TZ, set by
 * the Gladys supervisor).
 */
export function windows(now) {
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const night = (daysBack) => {
    // The night that ends `daysBack` days ago: from 18:00 the day before to noon.
    const start = new Date(now);
    start.setDate(start.getDate() - 1 - daysBack);
    start.setHours(18, 0, 0, 0);
    const end = new Date(now);
    end.setDate(end.getDate() - daysBack);
    end.setHours(12, 0, 0, 0);
    return { nightStart: start.getTime(), nightEnd: Math.min(end.getTime(), now) };
  };
  const tonight = night(0);
  const earlyMorning = new Date(now);
  earlyMorning.setHours(4, 0, 0, 0);
  return {
    earlyMorning: earlyMorning.getTime(),
    dayStart: dayStart.getTime(),
    ...tonight,
    // Before noon, the night that ends today may still be going on.
    open: tonight.nightEnd === now,
    previous: night(1),
  };
}

/**
 * @typedef {object} WatchReading
 * @property {string} identifier the fixed identifier of Gadgetbridge (MAC address)
 * @property {string} name the alias given in Gadgetbridge, or the device name
 * @property {string} manufacturer
 * @property {string|null} model the device type of Gadgetbridge (e.g. AMAZFITBIP)
 * @property {number|null} steps steps since local midnight
 * @property {number|null} heartRate last valid heart rate (bpm)
 * @property {number|null} restingHeartRate
 * @property {number|null} sleepMinutes sleep of the night that ends today
 * @property {number|null} battery percent
 * @property {number|null} lastData time of the newest data of the device (ms)
 *
 * @typedef {object} ExportReading
 * @property {WatchReading[]} watches the devices with health data, by name
 */

/**
 * @param {string} path a copy of the exported database
 * @param {{ now: number }} options
 * @returns {ExportReading}
 */
export function readExport(path, { now }) {
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (err) {
    db?.close();
    throw new ReadError('notSqlite', `not an SQLite database (${err.code ?? err.message})`);
  }
  try {
    return readDatabase(db, now);
  } catch (err) {
    if (err instanceof ReadError || err?.code !== 'ERR_SQLITE_ERROR') {
      throw err; // a bug of the reader is not a damaged file
    }
    // A copy taken while the sync tool was still writing, or a damaged file.
    throw new ReadError('corrupt', `the database cannot be read (${err.code ?? err.message})`);
  } finally {
    db.close();
  }
}

function readDatabase(db, now) {
  const tables = new Map(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map(({ name }) => [name, null]),
  );
  if (!tables.has('DEVICE')) {
    throw new ReadError('notGadgetbridge', 'no DEVICE table: not a Gadgetbridge database');
  }
  const columns = (table) => {
    if (tables.get(table) === null) {
      tables.set(
        table,
        new Set(
          db
            .prepare(`PRAGMA table_info("${table}")`)
            .all()
            .map((c) => c.name),
        ),
      );
    }
    return tables.get(table);
  };
  const names = [...tables.keys()].filter((name) => SAFE_NAME.test(name));
  const has = (table, ...wanted) => tables.has(table) && wanted.every((c) => columns(table).has(c));

  const activityTables = names.filter(
    (name) => name.endsWith('ACTIVITY_SAMPLE') && has(name, 'TIMESTAMP', 'DEVICE_ID', 'STEPS'),
  );
  const heartRateTables = names.filter(
    (name) =>
      name.endsWith('HEART_RATE_SAMPLE') && has(name, 'TIMESTAMP', 'DEVICE_ID', 'HEART_RATE'),
  );
  const restingTables = names.filter(
    (name) =>
      name.endsWith('HEART_RATE_RESTING_SAMPLE') &&
      has(name, 'TIMESTAMP', 'DEVICE_ID', 'HEART_RATE'),
  );
  const xiaomiSummary = has('XIAOMI_DAILY_SUMMARY_SAMPLE', 'TIMESTAMP', 'DEVICE_ID', 'HR_RESTING');
  const xiaomiSleep = has(
    'XIAOMI_SLEEP_TIME_SAMPLE',
    'TIMESTAMP',
    'DEVICE_ID',
    'WAKEUP_TIME',
    'TOTAL_DURATION',
  );
  const battery = has('BATTERY_LEVEL', 'TIMESTAMP', 'DEVICE_ID', 'LEVEL');

  const deviceColumns = columns('DEVICE');
  const optional = (column) => (deviceColumns.has(column) ? column : 'NULL');
  const devices = db
    .prepare(
      `SELECT _id AS id, NAME AS name, MANUFACTURER AS manufacturer, IDENTIFIER AS identifier,
        ${optional('ALIAS')} AS alias, ${optional('TYPE_NAME')} AS typeName FROM DEVICE`,
    )
    .all();

  const win = windows(now);
  const nowSeconds = Math.floor(now / 1000);
  const watches = [];
  for (const device of devices) {
    if (typeof device.identifier !== 'string' || device.identifier.trim() === '') {
      continue;
    }
    const id = device.id;
    const one = (sql, ...params) => db.prepare(sql).get(id, ...params);

    // The activity table this device writes in: the one with its newest sample.
    let activity = null;
    for (const table of activityTables) {
      const row = one(`SELECT MAX(TIMESTAMP) AS last FROM "${table}" WHERE DEVICE_ID = ?`);
      if (row?.last != null && (!activity || row.last > activity.last)) {
        activity = { table, last: Number(row.last) };
      }
    }

    let steps = null;
    let heartRate = null;
    let heartRateAt = -Infinity;
    if (activity) {
      const row = one(
        `SELECT SUM(STEPS) AS steps FROM "${activity.table}"
          WHERE DEVICE_ID = ? AND TIMESTAMP >= ? AND TIMESTAMP <= ? AND STEPS > 0`,
        Math.floor(win.dayStart / 1000),
        nowSeconds,
      );
      steps = Number(row?.steps ?? 0);
      if (columns(activity.table).has('HEART_RATE')) {
        const hr = one(
          `SELECT TIMESTAMP AS at, HEART_RATE AS bpm FROM "${activity.table}"
            WHERE DEVICE_ID = ? AND HEART_RATE BETWEEN ? AND ? AND TIMESTAMP BETWEEN ? AND ?
            ORDER BY TIMESTAMP DESC LIMIT 1`,
          HEART_RATE_MIN,
          HEART_RATE_MAX,
          Math.floor((now - HEART_RATE_MAX_AGE_MS) / 1000),
          nowSeconds,
        );
        if (hr) {
          heartRate = Number(hr.bpm);
          heartRateAt = Number(hr.at) * 1000;
        }
      }
    }
    for (const table of heartRateTables) {
      const hr = one(
        `SELECT TIMESTAMP AS at, HEART_RATE AS bpm FROM "${table}"
          WHERE DEVICE_ID = ? AND HEART_RATE BETWEEN ? AND ? AND TIMESTAMP BETWEEN ? AND ?
          ORDER BY TIMESTAMP DESC LIMIT 1`,
        HEART_RATE_MIN,
        HEART_RATE_MAX,
        now - HEART_RATE_MAX_AGE_MS,
        now,
      );
      if (hr && Number(hr.at) > heartRateAt) {
        heartRate = Number(hr.bpm);
        heartRateAt = Number(hr.at);
      }
    }

    let resting = null;
    const restingSources = restingTables.map((table) => [table, 'HEART_RATE']);
    if (xiaomiSummary) {
      restingSources.push(['XIAOMI_DAILY_SUMMARY_SAMPLE', 'HR_RESTING']);
    }
    for (const [table, column] of restingSources) {
      const row = one(
        `SELECT TIMESTAMP AS at, ${column} AS bpm FROM "${table}"
          WHERE DEVICE_ID = ? AND ${column} BETWEEN ? AND ? AND TIMESTAMP BETWEEN ? AND ?
          ORDER BY TIMESTAMP DESC LIMIT 1`,
        HEART_RATE_MIN,
        RESTING_MAX,
        now - RESTING_MAX_AGE_MS,
        now,
      );
      if (row && (!resting || Number(row.at) > resting.at)) {
        resting = { at: Number(row.at), bpm: Number(row.bpm) };
      }
    }

    let sleepMinutes = null;
    let hasSleepSessions = false;
    if (xiaomiSleep) {
      hasSleepSessions =
        one('SELECT 1 AS found FROM XIAOMI_SLEEP_TIME_SAMPLE WHERE DEVICE_ID = ? LIMIT 1') !==
        undefined;
      if (hasSleepSessions) {
        sleepMinutes = xiaomiNight(db, id, win);
        if (sleepMinutes === null && win.open) {
          // Not woken up yet (a session is written at the wake-up): last night stays.
          sleepMinutes = xiaomiNight(db, id, win.previous);
        }
      }
    }
    if (!hasSleepSessions && activity && !SLEEP_EXCLUDED_TYPES.has(device.typeName)) {
      const kinds = SLEEP_KINDS[activity.table];
      if (kinds && columns(activity.table).has('RAW_KIND')) {
        sleepMinutes = nightFromKinds(db, activity.table, id, win, kinds);
      }
    }

    let batteryLevel = null;
    let batteryAt = null;
    if (battery) {
      const indexFilter = columns('BATTERY_LEVEL').has('BATTERY_INDEX')
        ? 'AND BATTERY_INDEX = 0'
        : '';
      const row = one(
        `SELECT TIMESTAMP AS at, LEVEL AS level FROM BATTERY_LEVEL
          WHERE DEVICE_ID = ? AND LEVEL BETWEEN 0 AND 100 AND TIMESTAMP BETWEEN ? AND ?
            ${indexFilter}
          ORDER BY TIMESTAMP DESC LIMIT 1`,
        Math.floor((now - BATTERY_MAX_AGE_MS) / 1000),
        nowSeconds,
      );
      if (row) {
        batteryLevel = Number(row.level);
        batteryAt = Number(row.at) * 1000;
      }
    }

    const healthData = activity !== null || resting !== null || hasSleepSessions;
    if (!healthData) {
      continue; // headphones, scales of another kind, lights…: not a watch
    }
    const times = [
      activity ? Math.min(activity.last * 1000, now) : null,
      batteryAt,
      Number.isFinite(heartRateAt) ? heartRateAt : null,
      resting?.at ?? null,
    ].filter((value) => value !== null);
    watches.push({
      identifier: device.identifier.trim(),
      name: (device.alias?.trim() || device.name || device.identifier).trim(),
      manufacturer: device.manufacturer ?? '',
      model: device.typeName ?? null,
      steps,
      heartRate,
      restingHeartRate: resting?.bpm ?? null,
      sleepMinutes,
      battery: batteryLevel,
      lastData: times.length > 0 ? Math.max(...times) : null,
    });
  }
  watches.sort((a, b) => a.name.localeCompare(b.name) || a.identifier.localeCompare(b.identifier));
  return { watches };
}

/** Minutes asleep in the sleep sessions of the Xiaomi protocol that end in the night window. */
function xiaomiNight(db, deviceId, win) {
  const rows = db
    .prepare(
      `SELECT TIMESTAMP AS start, WAKEUP_TIME AS end, TOTAL_DURATION AS minutes
        FROM XIAOMI_SLEEP_TIME_SAMPLE
        WHERE DEVICE_ID = ? AND WAKEUP_TIME BETWEEN ? AND ?`,
    )
    .all(deviceId, win.nightStart, win.nightEnd);
  if (rows.length === 0) {
    return null;
  }
  let total = 0;
  for (const row of rows) {
    const minutes = Number(row.minutes);
    total +=
      Number.isFinite(minutes) && minutes > 0
        ? minutes
        : Math.max(0, (Number(row.end) - Number(row.start)) / 60000);
  }
  return Math.round(total);
}

/**
 * The sleep of "last night" from the activity kinds. Before noon, the night
 * that ends today counts once it is over (samples after the sleep, awake);
 * while the user is still asleep, or not asleep yet after midnight, the night
 * before stays: the value never drops to 0 at midnight.
 */
function nightFromKinds(db, table, deviceId, win, kinds) {
  const tonight = sleepFromKinds(db, table, deviceId, win, kinds);
  // A night with an awakening at 02:00 is not over: it counts once its last
  // sleep ends after 04:00, so the value does not flap during the night.
  const over =
    tonight && tonight.minutes > 0 && !tonight.ongoing && tonight.lastSleepEnd >= win.earlyMorning;
  if (!win.open || over) {
    return tonight?.minutes ?? null;
  }
  const previous = sleepFromKinds(db, table, deviceId, win.previous, kinds);
  if (previous) {
    return previous.minutes;
  }
  return tonight && !tonight.ongoing ? tonight.minutes : null;
}

/** Minutes whose activity kind is sleep in a night window; null without samples. */
function sleepFromKinds(db, table, deviceId, win, kinds) {
  const from = Math.floor(win.nightStart / 1000);
  const to = Math.floor(win.nightEnd / 1000);
  const rows = db
    .prepare(
      `SELECT TIMESTAMP AS at, RAW_KIND AS kind FROM "${table}"
        WHERE DEVICE_ID = ? AND TIMESTAMP BETWEEN ? AND ? ORDER BY TIMESTAMP`,
    )
    .all(deviceId, from, to);
  if (rows.length === 0) {
    return null;
  }
  const read = (kind) => (kinds.mask === null ? Number(kind) : Number(kind) & kinds.mask);
  let current = null;
  if (kinds.carry.size > 0) {
    // The kind in force when the window opens: the last real one before it.
    const before = db
      .prepare(
        `SELECT RAW_KIND AS kind FROM "${table}"
          WHERE DEVICE_ID = ? AND TIMESTAMP < ? AND RAW_KIND >= 0
            AND (RAW_KIND & 15) NOT IN (${[...kinds.carry].join(', ')})
          ORDER BY TIMESTAMP DESC LIMIT 1`,
      )
      .get(deviceId, from);
    current = before ? read(before.kind) : null;
  }
  const gaps = [];
  for (let i = 1; i < rows.length; i += 1) {
    gaps.push(Number(rows[i].at) - Number(rows[i - 1].at));
  }
  const usual =
    gaps.length > 0
      ? Math.min(...gaps.filter((gap) => gap > 0), SAMPLE_MAX_SECONDS)
      : SAMPLE_DEFAULT_SECONDS;
  let seconds = 0;
  let asleep = false;
  let lastSleepEnd = 0;
  rows.forEach((row, index) => {
    const raw = Number(row.kind);
    const kind = raw < 0 ? null : read(raw);
    if (kind !== null && !kinds.carry.has(kind)) {
      current = kind;
    } else if (kind === null && kinds.carry.size === 0) {
      current = null; // "not measured" ends a sleep run
    }
    asleep = current !== null && kinds.sleep.has(current);
    if (asleep) {
      const next = rows[index + 1];
      const span = next ? Number(next.at) - Number(row.at) : usual;
      seconds += Math.min(Math.max(span, 0), SAMPLE_MAX_SECONDS);
      lastSleepEnd = Number(row.at) + Math.min(Math.max(span, 0), SAMPLE_MAX_SECONDS);
    }
  });
  return { minutes: Math.round(seconds / 60), ongoing: asleep, lastSleepEnd: lastSleepEnd * 1000 };
}
