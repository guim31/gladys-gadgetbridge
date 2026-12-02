// -----------------------------------------------------------------------------
// The Gladys device: one per watch or band of the Gadgetbridge database,
// read-only, every feature always declared (a watch without heart sensor or
// without readable sleep leaves that feature without a value; the structure
// stays the same, so no "Update" in Discover).
//
// Gladys knows no health category: the couples are the closest generic ones
// of the core (test/fixtures/gladys-feature-table.json), as in gladys-fitbit.
// Counters without a unit carry it in their name.
//
// The external id rests on the fixed identifier Gadgetbridge gives the device
// (its Bluetooth address), stable across exports and reinstallations.
// `should_poll: false`: the container reads the export on its own timer.
// -----------------------------------------------------------------------------

import { formatDateTime, NAMES } from './i18n.js';

export const DEVICE_TYPE = 'watch';

// Feature keys: part of the external ids, permanent once published.
export const FEATURES = Object.freeze({
  STEPS: 'steps',
  HEART_RATE: 'heart-rate',
  RESTING_HEART_RATE: 'resting-heart-rate',
  SLEEP_DURATION: 'sleep-duration',
  BATTERY: 'battery',
  LAST_SYNC: 'last-sync',
});

const sensor = (category, type, min, max, unit) => ({ category, type, min, max, unit });
// min/max are NOT NULL in Gladys, text features included (0/0).
const SPECS = [
  [FEATURES.STEPS, 'steps', sensor('counter-sensor', 'integer', 0, 200000)],
  [FEATURES.HEART_RATE, 'heartRate', sensor('counter-sensor', 'integer', 0, 250)],
  [FEATURES.RESTING_HEART_RATE, 'restingHeartRate', sensor('counter-sensor', 'integer', 0, 250)],
  [FEATURES.SLEEP_DURATION, 'sleepDuration', sensor('duration', 'decimal', 0, 24, 'hours')],
  [FEATURES.BATTERY, 'battery', sensor('battery', 'integer', 0, 100, 'percent')],
  [FEATURES.LAST_SYNC, 'lastSync', sensor('text', 'text', 0, 0)],
];

/** The platform id of a watch: its Gadgetbridge identifier, lower case, hex only. */
export function platformId(identifier) {
  const compact = String(identifier)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return compact || 'unknown';
}

/** Ids of a watch. */
export function deviceIds(gladys, identifier) {
  return gladys.externalIds(DEVICE_TYPE, platformId(identifier));
}

/**
 * The device published in Discover.
 * @param {object} gladys
 * @param {import('./reader.js').WatchReading} watch
 * @param {string} language feature names, fixed when the user adds the device
 */
export function buildDevice(gladys, watch, language) {
  const ids = deviceIds(gladys, watch.identifier);
  const names = NAMES[language] ?? NAMES.fr;
  return {
    name: watch.name,
    external_id: ids.device,
    should_poll: false,
    features: SPECS.map(([key, nameKey, spec]) => ({
      name: names[nameKey],
      external_id: ids.feature(key),
      category: spec.category,
      type: spec.type,
      min: spec.min,
      max: spec.max,
      ...(spec.unit ? { unit: spec.unit } : {}),
      read_only: true,
      has_feedback: false,
    })),
  };
}

/**
 * The states of a watch. A value the export does not give is left out, never
 * published as 0: the last known one stays in Gladys.
 * @param {object} gladys
 * @param {import('./reader.js').WatchReading} watch
 * @param {string} language for the date of the last data
 */
export function buildStates(gladys, watch, language) {
  const ids = deviceIds(gladys, watch.identifier);
  const states = [];
  const number = (key, value) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      states.push({ device_feature_external_id: ids.feature(key), state: value });
    }
  };
  number(FEATURES.STEPS, watch.steps === null ? null : Math.min(watch.steps, 200000));
  number(FEATURES.HEART_RATE, watch.heartRate);
  number(FEATURES.RESTING_HEART_RATE, watch.restingHeartRate);
  if (typeof watch.sleepMinutes === 'number') {
    const hours = Math.min(24, watch.sleepMinutes / 60);
    number(FEATURES.SLEEP_DURATION, Math.round(hours * 100) / 100);
  }
  number(FEATURES.BATTERY, watch.battery);
  const date = formatDateTime(watch.lastData, language);
  if (date) {
    // An empty text is ignored by Gladys: say nothing rather than "".
    states.push({ device_feature_external_id: ids.feature(FEATURES.LAST_SYNC), text: date });
  }
  return states;
}
