// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `watch_summary`.
//
// The use case: a glance on the wall tablet — today's steps against the goal,
// last night's sleep, the heart rate, and whether the data is fresh (a phone
// that stopped exporting explains figures that do not move).
//
// Budget (8 components, 2 texts): three tiles (steps, sleep, heart rate) and
// one status list, which a setting hides. The figures are values, not bound
// to device features: the widget works before the watch is added to Gladys.
// Read only: no button.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { deviceIds } from './device.js';
import { deviceName } from './events.js';
import { formatDateTime, formatDecimal, formatInteger, pick } from './i18n.js';

export const WIDGET_KEY = 'watch_summary';

// Under this, the battery is worth a warning colour.
const LOW_BATTERY = 20;

export const TEXT = {
  steps: { en: 'Steps', fr: 'Pas', de: 'Schritte', es: 'Pasos' },
  sleep: { en: 'Sleep', fr: 'Sommeil', de: 'Schlaf', es: 'Sueño' },
  heart: { en: 'Heart rate', fr: 'Cœur', de: 'Puls', es: 'Pulso' },
  watch: { en: 'Watch', fr: 'Montre', de: 'Uhr', es: 'Reloj' },
  goal: { en: 'Step goal', fr: 'Objectif de pas', de: 'Schrittziel', es: 'Objetivo de pasos' },
  resting: { en: 'Resting HR', fr: 'FC au repos', de: 'Ruhepuls', es: 'FC en reposo' },
  lastData: {
    en: 'Last data',
    fr: 'Dernières données',
    de: 'Letzte Daten',
    es: 'Últimos datos',
  },
  export: { en: 'Export', fr: 'Export', de: 'Export', es: 'Exportación' },
  late: {
    en: 'Late: no new export',
    fr: 'En retard : pas de nouvel export',
    de: 'Verspätet: kein neuer Export',
    es: 'Con retraso: sin nueva exportación',
  },
  unreadable: {
    en: 'Unreadable, last figures',
    fr: 'Illisible, derniers chiffres',
    de: 'Nicht lesbar, letzte Werte',
    es: 'Ilegible, últimas cifras',
  },
  waiting: {
    en: 'Waiting for the first reading of the Gadgetbridge export…',
    fr: 'En attente de la première lecture de l’export Gadgetbridge…',
    de: 'Warte auf das erste Lesen des Gadgetbridge-Exports…',
    es: 'Esperando la primera lectura de la exportación de Gadgetbridge…',
  },
  noWatch: {
    en: 'No watch with health data in the export.',
    fr: 'Aucune montre avec des données de santé dans l’export.',
    de: 'Keine Uhr mit Gesundheitsdaten im Export.',
    es: 'Ningún reloj con datos de salud en la exportación.',
  },
};

const unit = { bpm: { en: 'bpm', fr: 'bpm', de: 'bpm', es: 'ppm' }, hours: 'h' };

/**
 * @param {object} options
 * @param {import('./reader.js').WatchReading[]|null} options.watches the last reading, null if none
 * @param {object|null} [options.problem] the status text of the current problem
 * @param {boolean} [options.late] the export is older than the configured delay
 * @param {object} options.gladys for the names given in Gladys
 * @param {{ stepGoal: number }} options.config
 * @param {{ device?: string, hide_details?: boolean }} [options.settings]
 * @param {string} options.language the language of the dashboard user
 */
export function buildWatchContent({
  watches,
  problem = null,
  late = false,
  gladys,
  config,
  settings = {},
  language,
}) {
  const t = (text) => pick(text, language);
  if (!watches) {
    return {
      ttl_seconds: 60,
      components: [{ type: 'text', variant: 'body', text: t(problem ?? TEXT.waiting) }],
    };
  }
  const watch =
    watches.find((item) => deviceIds(gladys, item.identifier).device === settings.device) ??
    watches[0];
  if (!watch) {
    return {
      ttl_seconds: 300,
      components: [{ type: 'text', variant: 'body', text: t(TEXT.noWatch) }],
    };
  }

  const reached = watch.steps !== null && watch.steps >= config.stepGoal;
  const components = [
    {
      type: 'value',
      label: t(TEXT.steps),
      icon: 'activity',
      value: watch.steps ?? '–',
      ...(reached ? { color: WIDGET_COLORS.SUCCESS } : {}),
    },
    {
      type: 'value',
      label: t(TEXT.sleep),
      icon: 'moon',
      value: watch.sleepMinutes === null ? '–' : formatDecimal(watch.sleepMinutes / 60, language),
      unit: unit.hours,
    },
    {
      type: 'value',
      label: t(TEXT.heart),
      icon: 'heart',
      value: watch.heartRate ?? '–',
      unit: t(unit.bpm),
    },
  ];
  if (settings.hide_details === true) {
    return { ttl_seconds: 300, components };
  }

  const items = [];
  items.push({
    label: t(TEXT.watch),
    value: clip(
      watch.battery === null
        ? deviceName(gladys, watch)
        : `${deviceName(gladys, watch)} · ${watch.battery} %`,
    ),
    icon: 'watch',
    color:
      watch.battery !== null && watch.battery <= LOW_BATTERY
        ? WIDGET_COLORS.WARNING
        : WIDGET_COLORS.NEUTRAL,
  });
  if (watch.steps !== null) {
    const percent = Math.round((watch.steps / config.stepGoal) * 100);
    items.push({
      label: t(TEXT.goal),
      value: `${formatInteger(watch.steps, language)} / ${formatInteger(config.stepGoal, language)} (${percent} %)`,
      icon: reached ? 'check-circle' : 'target',
      color: reached ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (watch.restingHeartRate !== null) {
    items.push({
      label: t(TEXT.resting),
      value: `${watch.restingHeartRate} ${t(unit.bpm)}`,
      icon: 'heart',
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (watch.lastData !== null) {
    items.push({
      label: t(TEXT.lastData),
      value: formatDateTime(watch.lastData, language),
      icon: 'refresh-cw',
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (late || problem) {
    items.unshift({
      label: t(TEXT.export),
      value: clip(t(problem ? TEXT.unreadable : TEXT.late)),
      icon: 'alert-triangle',
      color: WIDGET_COLORS.WARNING,
    });
  }
  components.push({ type: 'status', items });
  return { ttl_seconds: 300, components };
}

/** A status value holds 40 characters. */
function clip(text) {
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
