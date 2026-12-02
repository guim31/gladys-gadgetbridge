// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Hours without a new export before the `export_stale` scene trigger fires
// (and the widget shows the export as late).
export const STALE_CHOICES = ['6', '12', '24', '48'];

export const STEP_GOAL_MIN = 1000;
export const STEP_GOAL_MAX = 100000;

export const DEFAULT_CONFIG = {
  file: '',
  language: 'fr',
  step_goal: 10000,
  stale_hours: '24',
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const stale = String(source.stale_hours ?? DEFAULT_CONFIG.stale_hours);
  return {
    file: normalizeFile(source.file),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
    stepGoal: parseStepGoal(source.step_goal),
    staleHours: Number(STALE_CHOICES.includes(stale) ? stale : DEFAULT_CONFIG.stale_hours),
  };
}

/**
 * The file name typed by the user, relative to the export folder. Leading
 * slashes and the folder itself are tolerated (people paste what they see);
 * a path that climbs out of the folder is refused (empty: automatic choice).
 */
export function normalizeFile(value) {
  if (typeof value !== 'string') {
    return '';
  }
  let file = value.trim().replace(/\\/g, '/');
  file = file.replace(/^\/?data\/gadgetbridge\//, '').replace(/^\/+/, '');
  if (file.split('/').some((part) => part === '..')) {
    return '';
  }
  return file;
}

function parseStepGoal(value) {
  const number = typeof value === 'string' ? Number(value.replace(/[\s.,]/g, '')) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    return DEFAULT_CONFIG.step_goal;
  }
  return Math.min(STEP_GOAL_MAX, Math.max(STEP_GOAL_MIN, Math.round(number)));
}
