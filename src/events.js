// -----------------------------------------------------------------------------
// Scene triggers (manifest `scene_triggers`, Gladys 5.1+).
//
// - `step_goal_reached`: today's steps of a watch crossed the goal of the
//   configuration. Once a day per watch. A threshold on the "Steps today"
//   state would fire again after every midnight reset and every restart
//   that republishes the value; this one is announced once, and its
//   variables (watch, steps, goal) go straight into a message.
// - `export_stale`: no new export for the configured number of hours. The
//   core cannot see it (the states keep their last values), and it is the
//   usual failure of this setup: the phone stopped syncing (battery saver,
//   Syncthing stopped, folder moved). Once per export file version.
//
// What was announced is kept in /data: a restart never fires twice. The very
// first reading of a watch (or of the export) only records the situation: a
// goal reached, or an export already late, before the installation is not
// news. Each method returns the events and a `commit` that records them: the
// app calls it once Gladys has accepted the events, so a refused one is tried
// again at the next cycle.
// -----------------------------------------------------------------------------

import { deviceIds, platformId } from './device.js';
import { formatDateTime } from './i18n.js';

export const TRIGGERS = Object.freeze({
  STEP_GOAL_REACHED: 'step_goal_reached',
  EXPORT_STALE: 'export_stale',
});

/** "2026-12-02", the local day of an instant (TZ of the process). */
export function dayKey(instant) {
  const date = new Date(instant);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * @param {object} options
 * @param {import('./store.js').Store} options.store
 * @param {object} options.gladys for the external ids
 */
export function createEventDetector({ store, gladys }) {
  return {
    /**
     * The step events of a reading, with a `commit(accepted)` that records the
     * first look at each watch and the events Gladys accepted (only those: a
     * refused one comes back at the next cycle, the other ones never twice).
     * @param {import('./reader.js').WatchReading[]} watches
     * @param {{ stepGoal: number, language: string }} config
     * @param {number} now
     */
    async steps(watches, config, now) {
      const seen = (await store.get('goals')) ?? {};
      const next = { ...seen };
      const today = dayKey(now);
      const events = [];
      for (const watch of watches) {
        const key = platformId(watch.identifier);
        const first = !(key in seen);
        if (first) {
          next[key] = '';
        }
        if (watch.steps === null || watch.steps < config.stepGoal || seen[key] === today) {
          continue;
        }
        if (first) {
          next[key] = today;
        } else {
          events.push({
            mark: key,
            key: TRIGGERS.STEP_GOAL_REACHED,
            data: {
              device: deviceIds(gladys, watch.identifier).device,
              watch: deviceName(gladys, watch),
              steps: watch.steps,
              goal: config.stepGoal,
            },
          });
        }
      }
      const commit = async (accepted = events) => {
        for (const event of accepted) {
          next[event.mark] = today;
        }
        if (JSON.stringify(next) !== JSON.stringify(seen)) {
          await store.set('goals', next);
        }
      };
      return { events, commit };
    },

    /**
     * The stale-export event, once per version of the export file.
     * @param {{ mtimeMs: number }|null} file the export, null when absent
     * @param {{ staleHours: number, language: string }} config
     * @param {number} now
     */
    async stale(file, config, now) {
      const none = { events: [], commit: async () => {} };
      if (!file) {
        return none;
      }
      const age = now - file.mtimeMs;
      const late = age >= config.staleHours * 60 * 60 * 1000;
      const announced = await store.get('staleAnnounced');
      if (announced === undefined) {
        // First look at an export: record, announce nothing.
        return {
          events: [],
          commit: () => store.set('staleAnnounced', late ? file.mtimeMs : null),
        };
      }
      if (!late || announced === file.mtimeMs) {
        return none;
      }
      return {
        commit: async (accepted) => {
          if (accepted.length > 0) {
            await store.set('staleAnnounced', file.mtimeMs);
          }
        },
        events: [
          {
            key: TRIGGERS.EXPORT_STALE,
            data: {
              hours: Math.floor(age / (60 * 60 * 1000)),
              last_export: formatDateTime(file.mtimeMs, config.language),
            },
          },
        ],
      };
    },
  };
}

/** The name the user gave the device in Gladys, the Gadgetbridge one otherwise. */
export function deviceName(gladys, watch) {
  const externalId = deviceIds(gladys, watch.identifier).device;
  const created = (gladys.devices ?? []).find((device) => device.external_id === externalId);
  return created?.name || watch.name;
}
