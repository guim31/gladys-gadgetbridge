// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake one)
// and returns the app, so index.js stays a few lines and the tests drive the
// very same wiring.
//
// Data flow: a timer looks at the export file every minute (a `stat`, nothing
// more). When the file changed, or the day changed (steps start again at
// midnight), the export is copied and read (src/source.js, src/reader.js);
// the reading becomes the devices of Discover, their states (only the
// changes, a heartbeat every 6 hours), the scene events (src/events.js) and
// the content of the widget (src/widgets.js).
//
// Health data never reaches the logs: they say what happened (export found,
// unreadable, back), never a figure.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { buildDevice, buildStates, deviceIds } from './device.js';
import { createEventDetector, dayKey } from './events.js';
import { everyLanguage, formatDateTime, MESSAGES, STATUS } from './i18n.js';
import { createIssueLog } from './issues.js';
import { readExport } from './reader.js';
import { createSource } from './source.js';
import { DEFAULT_DATA_DIR, Store } from './store.js';
import { buildWatchContent, WIDGET_KEY } from './widgets.js';

const logger = createLogger({ name: 'gadgetbridge' });

// An unchanged value is sent again after this long: Gladys shows "no recent
// value" past 48 hours (a watch left in a drawer keeps its last figures).
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
// How often the export file is looked at (a stat; it is read only if changed).
export const CHECK_MS = 60 * 1000;

export const ACTION_CHECK = 'check_export';

/** A failure shown in red by Gladys, in every language. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams
 * @param {string} [options.dataDir]
 * @param {boolean} [options.timers]
 * @param {() => number} [options.now]
 */
export function registerHandlers(gladys, options = {}) {
  const dataDir = options.dataDir ?? process.env.DATA_DIR ?? DEFAULT_DATA_DIR;
  const store = new Store(dataDir);
  const source = createSource(dataDir);
  const now = options.now ?? Date.now;
  const timers = options.timers ?? true;
  const events = createEventDetector({ store, gladys });
  const issues = createIssueLog(logger);
  let config = normalizeConfig();

  let watches = null; // last reading, kept while the export is unreadable
  let file = null; // the export last read: { path, name, size, mtimeMs }
  let signature = null;
  let failedSignature = null; // the export that could not be read: not read again until it changes
  let readDay = null;
  let problem = null; // a key of STATUS, or null
  let statusKey; // last connection status sent, to send only changes
  let published = null; // JSON of the devices last published in Discover
  let widgetState = null; // what the widget shows, to refresh it only on change
  let running = null;
  let timer = null;
  let stopped = false;

  async function setStatus(key) {
    if (key === statusKey) {
      return;
    }
    if (key === null) {
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, STATUS[key]);
    }
    statusKey = key; // only once sent: a refused status is sent again next time
  }

  function isLate() {
    return file !== null && now() - file.mtimeMs >= config.staleHours * 60 * 60 * 1000;
  }

  function refreshWidgetIfChanged(force = false) {
    const state = JSON.stringify([watches, problem, isLate()]);
    if (force || state !== widgetState) {
      widgetState = state;
      gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  async function publishDevices({ force = false } = {}) {
    const devices = (watches ?? []).map((watch) => buildDevice(gladys, watch, config.language));
    const json = JSON.stringify(devices);
    if (!force && json === published) {
      return;
    }
    published = json;
    await gladys.publishDiscoveredDevices(devices);
  }

  async function publishStates() {
    const created = new Set((gladys.devices ?? []).map((device) => device.external_id));
    const states = (watches ?? [])
      .filter((watch) => created.has(deviceIds(gladys, watch.identifier).device))
      .flatMap((watch) => buildStates(gladys, watch, config.language));
    if (states.length === 0) {
      return;
    }
    const { count } = await gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
    logger.debug(`${count} state(s) published`);
  }

  async function fail(key, message) {
    issues.fail('export', `Gadgetbridge export: ${message}`);
    problem = key;
    await setStatus(key).catch(() => {});
    refreshWidgetIfChanged();
  }

  /** One look at the export; read it when it changed. Errors are reported, never thrown. */
  async function cycle({ force = false } = {}) {
    let located;
    try {
      located = await source.locate(config.file);
    } catch (err) {
      failedSignature = null; // a file that comes back is read again
      await fail(err.kind ?? 'failed', err.message);
      return;
    }
    const at = now();
    const sig = `${located.path}|${located.size}|${located.mtimeMs}`;
    if (!force && problem !== null && sig === failedSignature) {
      return; // the same unreadable file: copying it again every minute would not help
    }
    const changed = force || sig !== signature || dayKey(at) !== readDay;
    if (!changed && problem !== null) {
      // The export read last is back (a folder unmounted for a while).
      problem = null;
      issues.ok('export', 'Gadgetbridge export read again');
      await setStatus(null).catch(() => {});
    }
    if (changed) {
      try {
        const copy = await source.copy(located.path);
        ({ watches } = readExport(copy, { now: at }));
      } catch (err) {
        failedSignature = sig;
        await fail(err.kind ?? 'failed', err.message);
        return;
      }
      failedSignature = null;
      if (file?.path !== located.path) {
        logger.info(`Reading the export ${located.name}: ${watches.length} watch(es)`);
      }
      file = located;
      signature = sig;
      readDay = dayKey(at);
      problem = null;
      issues.ok('export', 'Gadgetbridge export read again');
      await setStatus(null).catch(() => {});
      try {
        await publishDevices({ force }); // forced: a Discover scan shows them again
      } catch (err) {
        logger.warn(`Gladys refused the devices: ${err.message}`);
      }
    }
    // Gladys' side: a refused publication must not stop the scene events.
    try {
      await publishStates();
      issues.ok('states', 'States accepted by Gladys again');
    } catch (err) {
      issues.fail('states', `Gladys refused the states: ${err.message}`);
    }
    // An event is recorded as announced only once Gladys accepted it: a
    // refused one is tried again at the next cycle.
    const batches = [];
    try {
      if (watches) {
        batches.push(await events.steps(watches, config, at));
      }
      batches.push(await events.stale(file, config, at));
    } catch (err) {
      logger.warn(`Scene events: ${err.message}`);
    }
    for (const batch of batches) {
      const accepted = [];
      for (const event of batch.events) {
        logger.debug(`Scene event ${event.key}`);
        try {
          await gladys.publishSceneEvent(event.key, event.data);
          accepted.push(event);
        } catch (err) {
          logger.warn(`Gladys refused the scene event ${event.key}: ${err.message}`);
        }
      }
      await batch.commit(accepted).catch((err) => logger.warn(`State under /data: ${err.message}`));
    }
    refreshWidgetIfChanged();
  }

  /** One cycle at a time: a second caller waits for the first, then runs. */
  async function run(options) {
    while (running) {
      await running.catch(() => {});
    }
    running = cycle(options).finally(() => {
      running = null;
    });
    return running;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped) {
      return;
    }
    timer = setTimeout(async () => {
      timer = null;
      try {
        if (gladys.connected !== false) {
          await run();
        }
      } catch (err) {
        // Never an unhandled rejection: it would stop the container.
        logger.warn(`Check of the export failed: ${err.message}`);
      } finally {
        schedule();
      }
    }, CHECK_MS);
  }

  // --- Discovery: the watches of the last reading ----------------------------
  gladys.onScanRequest(async () => {
    logger.debug('onScanRequest');
    await run({ force: true });
  });

  // --- A watch was added or changed: Gladys dropped the states sent before ---
  const resend = async () => {
    await publishStates();
    refreshWidgetIfChanged(true);
  };
  gladys.onDeviceCreated(resend);
  gladys.onDeviceUpdated(resend);
  gladys.onDeviceDeleted(async () => refreshWidgetIfChanged(true));

  // --- Configuration action: check the export ----------------------------------
  gladys.onAction(ACTION_CHECK, async () => {
    logger.info('Action: check the export');
    try {
      await run({ force: true });
    } catch (err) {
      logger.warn(`Check of the export failed: ${err.message}`);
      throw new ActionFailure(STATUS.failed);
    }
    if (problem) {
      throw new ActionFailure(STATUS[problem]);
    }
    if (watches.length === 0) {
      throw new ActionFailure(everyLanguage((lang) => MESSAGES.noWatch[lang](file.name)));
    }
    const newest = Math.max(...watches.map((watch) => watch.lastData ?? -Infinity));
    return everyLanguage((lang) =>
      MESSAGES.checked[lang](
        file.name,
        watches.length,
        formatDateTime(newest, lang) ?? MESSAGES.unknown[lang],
      ),
    );
  });

  // --- Dashboard widget --------------------------------------------------------
  gladys.onWidgetGet(WIDGET_KEY, async ({ settings, language }) =>
    buildWatchContent({
      watches,
      problem: problem ? STATUS[problem] : null,
      late: isLate(),
      gladys,
      config,
      settings: settings ?? {},
      language: ['en', 'fr', 'de', 'es'].includes(language) ? language : config.language,
    }),
  );

  // --- Configuration updated by the user ---------------------------------------
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('Configuration updated');
    config = normalizeConfig(newConfig);
    await run({ force: true });
    await publishDevices({ force: true });
    refreshWidgetIfChanged(true);
  });

  // --- Connection lifecycle ----------------------------------------------------
  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      statusKey = undefined; // Gladys may have restarted: send the status again
      await source.prepare().catch((err) => logger.warn(`Export folder: ${err.message}`));
      stopped = false;
      schedule();
      await run({ force: true });
      await publishDevices({ force: true });
      refreshWidgetIfChanged(true);
    } catch (err) {
      logger.error(`Post-connection initialization failed: ${err.message}`);
      await gladys.setConnectionStatus(false, STATUS.initFailed).catch(() => {});
    }
  });

  return {
    source,
    store,
    get watches() {
      return watches;
    },
    /** Resolves once the cycle in progress, if any, is over. */
    async idle() {
      await running?.catch(() => {});
    },
    run,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
      await running?.catch(() => {});
      await store.flush();
    },
  };
}
