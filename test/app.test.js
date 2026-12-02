// -----------------------------------------------------------------------------
// The whole integration against the SDK's fake Gladys and a Gadgetbridge
// export on disk: discovery, states, the check action (green and red), new
// exports, the widget, calm logs.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { CHECK_MS } from '../src/app.js';
import { STATUS } from '../src/i18n.js';
import { buildWatchContent, WIDGET_KEY } from '../src/widgets.js';
import { at, NOW } from './helpers/gadgetbridge-db.js';
import { addDevices, createWorld, EXPORT_NAME, settle, writeExport } from './helpers/world.js';

const BIP = 'ext:test-integration:watch:f00000000001';
const feature = (device, key) => `${device}:${key}`;

const stateOf = (world, id) =>
  world.gladys.fake.states.filter((state) => state.device_feature_external_id === id).at(-1);

test('every watch of the export is offered in Discover, nothing is published before it is added', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const devices = world.gladys.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => device.name),
    ['Amazfit Bip', 'Bangle.js 2', 'Pebble Time', 'Xiaomi Smart Band 8'],
  );
  assert.equal(devices[0].external_id, BIP);
  assert.equal(devices[0].should_poll, false);
  assert.equal(world.gladys.fake.states.length, 0);
  assert.equal(world.gladys.fake.connectionStatus?.connected ?? true, true);
});

test('an added watch gets its states at once, with the date of its last data', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await addDevices(world, (device) => device.external_id === BIP);
  assert.equal(stateOf(world, feature(BIP, 'steps')).state, 3000);
  assert.equal(stateOf(world, feature(BIP, 'heart-rate')).state, 72);
  assert.equal(stateOf(world, feature(BIP, 'resting-heart-rate')).state, 58);
  assert.equal(stateOf(world, feature(BIP, 'sleep-duration')).state, 7);
  assert.equal(stateOf(world, feature(BIP, 'battery')).state, 74);
  assert.equal(stateOf(world, feature(BIP, 'last-sync')).text, '18 nov., 09:29');
  // Only the added watch.
  assert.ok(world.gladys.fake.states.every((s) => s.device_feature_external_id.startsWith(BIP)));
});

test('a new export is read within a minute; an unchanged one is not read again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = { value: NOW };
  const world = await createWorld({ clock, timers: true });
  t.after(() => world.app.stop());
  await addDevices(world);
  const reads = [];
  const copy = world.app.source.copy;
  world.app.source.copy = (path) => {
    reads.push(path);
    return copy(path);
  };
  const tick = async () => {
    clock.value += CHECK_MS;
    t.mock.timers.tick(CHECK_MS);
    await settle();
    await world.app.idle();
  };
  await tick();
  await tick();
  assert.equal(reads.length, 0, 'same file, same day: no reading');

  writeExport(world.dataDir, {
    mtime: NOW + 60000,
    edit(db) {
      db.prepare('INSERT INTO MI_BAND_ACTIVITY_SAMPLE VALUES (?, 1, 1, 50, 500, 1, 90)').run(
        at(18, '09:31'),
      );
    },
  });
  await tick();
  assert.equal(reads.length, 1);
  assert.equal(stateOf(world, feature(BIP, 'steps')).state, 3500);
  assert.equal(stateOf(world, feature(BIP, 'heart-rate')).state, 90);
});

test('the export file is never modified', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const path = join(world.dataDir, 'gadgetbridge', EXPORT_NAME);
  const before = readFileSync(path);
  await addDevices(world);
  await world.gladys.fake.action('check_export');
  await world.gladys.fake.widgetGet(WIDGET_KEY, { language: 'fr', settings: {} });
  assert.deepEqual(readFileSync(path), before);
  assert.deepEqual(
    readdirSync(join(world.dataDir, 'gadgetbridge')),
    [EXPORT_NAME],
    'no -wal, -shm',
  );
});

test('check the export: green with what was read, red with the reason', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const ok = await world.gladys.fake.action('check_export');
  assert.equal(ok.success, true, JSON.stringify(ok));
  const message = ok.data?.message ?? ok.data;
  assert.match(JSON.stringify(message), /Export Gadgetbridge lu : 4 montre\(s\)/);

  rmSync(join(world.dataDir, 'gadgetbridge', EXPORT_NAME));
  const missing = await world.gladys.fake.action('check_export');
  assert.equal(missing.success, false);
  assert.equal(missing.error.fr, STATUS.noFile.fr);
  assert.deepEqual(world.gladys.fake.connectionStatus, {
    connected: false,
    message: STATUS.noFile,
  });

  writeFileSync(
    join(world.dataDir, 'gadgetbridge', 'export.zip'),
    'SQLite format 3\0' + 'x'.repeat(200),
  );
  const broken = await world.gladys.fake.action('check_export');
  assert.equal(broken.success, false);
  assert.equal(broken.error.fr, STATUS.notSqlite.fr);
});

test('a file named in the configuration that does not exist is reported, the last figures stay', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.gladys.fake.configUpdated({ file: 'other-phone/Gadgetbridge' });
  await settle();
  assert.deepEqual(world.gladys.fake.connectionStatus, {
    connected: false,
    message: STATUS.fileMissing,
  });
  const ack = await world.gladys.fake.widgetGet(WIDGET_KEY, { language: 'en', settings: {} });
  const status = ack.data.content.components.find((component) => component.type === 'status');
  assert.equal(status.items[0].value, 'Unreadable, last figures');
  await world.gladys.fake.configUpdated({ file: '' });
  await settle();
  assert.deepEqual(world.gladys.fake.connectionStatus, { connected: true });
});

test('the widget is valid in every language and situation, and follows the chosen watch', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const band = 'ext:test-integration:watch:f00000000002';
  for (const language of ['en', 'fr', 'de', 'es']) {
    for (const settings of [{}, { device: band }, { hide_details: true }]) {
      const ack = await world.gladys.fake.widgetGet(WIDGET_KEY, { language, settings });
      assert.equal(ack.success, true, ack.error);
      const { content } = ack.data;
      assert.deepEqual(validateWidgetContent(content), [], JSON.stringify(content));
      if (settings.device) {
        assert.equal(content.components[0].value, 4200);
      }
      if (settings.hide_details) {
        assert.equal(content.components.length, 3);
      }
    }
  }
  const empty = await createWorld({ withExport: false });
  t.after(() => empty.app.stop());
  const waiting = await empty.gladys.fake.widgetGet(WIDGET_KEY, { language: 'de', settings: {} });
  assert.equal(waiting.data.content.components[0].text, STATUS.noFile.de);
});

test('the widget shows the name given in Gladys, and warns when the export is late', async (t) => {
  const clock = { value: NOW };
  const world = await createWorld({ clock });
  t.after(() => world.app.stop());
  const [device] = await addDevices(world, (item) => item.external_id === BIP);
  await world.gladys.fake.deviceUpdated({ ...device, name: 'Montre de Camille' });
  clock.value = NOW + 30 * 3600000;
  await world.app.run();
  const ack = await world.gladys.fake.widgetGet(WIDGET_KEY, { language: 'fr', settings: {} });
  const status = ack.data.content.components.find((component) => component.type === 'status');
  assert.equal(status.items[0].value, 'En retard : pas de nouvel export');
  assert.match(status.items[1].value, /^Montre de Camille · 74 %$/);
});

test('a step goal fires once a day per watch, never at the first reading', async (t) => {
  const clock = { value: NOW };
  const world = await createWorld({ clock, config: { step_goal: 1000 } });
  t.after(() => world.app.stop());
  assert.equal(world.gladys.fake.sceneEvents.length, 0, 'already reached before: not news');
  writeExport(world.dataDir, { mtime: NOW + 60000 });
  clock.value = NOW + 120000;
  await world.app.run();
  assert.equal(world.gladys.fake.sceneEvents.length, 0, 'same day: already announced');
  // The next day, the Pebble walks 1 200 steps by 09:00.
  clock.value = Date.parse('2026-11-19T09:00:00+01:00');
  writeExport(world.dataDir, {
    mtime: clock.value - 60000,
    edit(db) {
      const sample = db.prepare(
        'INSERT INTO PEBBLE_HEALTH_ACTIVITY_SAMPLE VALUES (?, 4, 1, NULL, 10, 20, 0)',
      );
      for (let i = 0; i < 60; i += 1) {
        sample.run(Date.parse('2026-11-19T08:00:00+01:00') / 1000 + i * 60);
      }
    },
  });
  await world.app.run();
  await settle();
  const events = world.gladys.fake.sceneEvents;
  assert.equal(events.length, 1);
  assert.equal(events[0].key, 'step_goal_reached');
  assert.deepEqual(events[0].data, {
    device: 'ext:test-integration:watch:f00000000004',
    watch: 'Pebble Time',
    steps: 1200,
    goal: 1000,
  });
});

test('a normal reading writes nothing at the info level, a lasting failure one line', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'info';
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  for (const stream of ['log', 'error']) {
    t.mock.method(console, stream, (...args) => lines.push(args.map(String).join(' ')));
  }
  const clock = { value: NOW };
  const world = await createWorld({ clock, timers: true });
  t.after(() => world.app.stop());
  await addDevices(world);
  const tick = async () => {
    clock.value += CHECK_MS;
    t.mock.timers.tick(CHECK_MS);
    await settle();
    await world.app.idle();
  };
  const startup = lines.length;
  writeExport(world.dataDir, { mtime: NOW + 60000 });
  for (let i = 0; i < 5; i += 1) {
    await tick();
  }
  assert.deepEqual(lines.slice(startup), [], 'new export, five checks: not a line');

  rmSync(join(world.dataDir, 'gadgetbridge', EXPORT_NAME));
  for (let i = 0; i < 4; i += 1) {
    await tick();
  }
  writeExport(world.dataDir, { mtime: NOW + 600000 });
  await tick();
  const written = lines.slice(startup);
  assert.equal(written.length, 2, written.join('\n'));
  assert.match(written[0], /WARN.*no SQLite file in the export folder/);
  assert.match(written[1], /INFO.*read again/);
  // No health figure in the logs.
  assert.ok(!written.join('\n').match(/3000|3 000|F0:00/));
});

test('the widget content is rendered as sent in every situation', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const watches = world.app.watches;
  const low = { ...watches[0], battery: 9, steps: 12345, name: 'A'.repeat(60) };
  const empty = {
    ...watches[0],
    steps: null,
    heartRate: null,
    restingHeartRate: null,
    sleepMinutes: null,
    battery: null,
    lastData: null,
  };
  const situations = [
    { watches },
    { watches: [low], late: true },
    { watches: [empty] },
    { watches, problem: STATUS.unreadable },
    { watches: [] },
    { watches: null },
    { watches: null, problem: STATUS.notGadgetbridge },
  ];
  for (const situation of situations) {
    for (const language of ['en', 'fr', 'de', 'es']) {
      const content = buildWatchContent({
        gladys: world.gladys,
        config: { stepGoal: 10000 },
        language,
        ...situation,
      });
      assert.deepEqual(validateWidgetContent(content), [], JSON.stringify(content));
    }
  }
});

test('a restart never announces the same step goal again', async (t) => {
  const clock = { value: NOW };
  const first = await createWorld({ clock, config: { step_goal: 3500 } });
  writeExport(first.dataDir, {
    mtime: NOW + 60000,
    edit(db) {
      db.exec('UPDATE MI_BAND_ACTIVITY_SAMPLE SET STEPS = 24 WHERE STEPS = 20');
    },
  });
  clock.value = NOW + 120000;
  await first.app.run();
  await first.app.stop();
  assert.equal(first.gladys.fake.sceneEvents.length, 1);
  const second = await createWorld({
    clock,
    withExport: false,
    dataDir: first.dataDir,
    config: { step_goal: 3500 },
  });
  t.after(() => second.app.stop());
  assert.equal(second.gladys.fake.sceneEvents.length, 0);
});

test('an event refused by Gladys is published again at the next cycle', async (t) => {
  const clock = { value: NOW };
  const world = await createWorld({ clock });
  t.after(() => world.app.stop());
  const publish = world.gladys.publishSceneEvent.bind(world.gladys);
  let refuse = true;
  world.gladys.publishSceneEvent = async (...args) => {
    if (refuse) {
      throw new Error('HTTP 429');
    }
    return publish(...args);
  };
  clock.value = NOW + 30 * 3600000; // the export is now late
  await world.app.run();
  assert.equal(world.gladys.fake.sceneEvents.length, 0);
  refuse = false;
  await world.app.run();
  await world.app.run();
  assert.deepEqual(
    world.gladys.fake.sceneEvents.map((event) => event.key),
    ['export_stale'],
  );
});

test('an export already late at installation is not announced, a later one is', async (t) => {
  const clock = { value: NOW };
  const dataDir = mkdtempSync(join(tmpdir(), 'gb-late-'));
  writeExport(dataDir, { mtime: NOW - 40 * 3600000 });
  const world = await createWorld({ clock, dataDir, withExport: false });
  t.after(() => world.app.stop());
  await world.app.run();
  assert.equal(world.gladys.fake.sceneEvents.length, 0);
  writeExport(dataDir, { mtime: NOW });
  clock.value = NOW + 25 * 3600000;
  await world.app.run();
  assert.deepEqual(
    world.gladys.fake.sceneEvents.map((event) => event.key),
    ['export_stale'],
  );
});

test('a damaged export is reported once and not copied again until it changes', async (t) => {
  const world = await createWorld({ withExport: false });
  t.after(() => world.app.stop());
  const path = join(world.dataDir, 'gadgetbridge', EXPORT_NAME);
  writeFileSync(path, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(4000, 7)]));
  let copies = 0;
  const copy = world.app.source.copy;
  world.app.source.copy = (file) => {
    copies += 1;
    return copy(file);
  };
  await world.app.run();
  await world.app.run();
  await world.app.run();
  assert.equal(copies, 1);
  assert.ok(
    ['corrupt', 'notSqlite'].some(
      (key) => world.gladys.fake.connectionStatus.message?.en === STATUS[key].en,
    ),
  );
  writeExport(world.dataDir, { mtime: NOW });
  await world.app.run();
  assert.deepEqual(world.gladys.fake.connectionStatus, { connected: true });
});

test('a failing write under /data never stops the timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = { value: NOW };
  const world = await createWorld({ clock, timers: true });
  t.after(() => world.app.stop());
  world.app.store.set = async () => {
    throw new Error('EROFS');
  };
  writeExport(world.dataDir, { mtime: NOW + 60000 });
  for (let i = 0; i < 2; i += 1) {
    clock.value += CHECK_MS;
    t.mock.timers.tick(CHECK_MS);
    await settle();
    await world.app.idle();
  }
  const ack = await world.gladys.fake.action('check_export');
  assert.equal(ack.success, true);
});

test('a Discover scan publishes the watches again, even unchanged', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const published = [];
  const publish = world.gladys.publishDiscoveredDevices.bind(world.gladys);
  world.gladys.publishDiscoveredDevices = async (devices) => {
    published.push(devices.length);
    return publish(devices);
  };
  await world.app.run(); // the minute check: nothing new, nothing published
  assert.deepEqual(published, []);
  await world.gladys.fake.scanRequest();
  await settle();
  await world.app.idle();
  assert.deepEqual(published, [4]);
});
