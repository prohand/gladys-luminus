import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { SCENE_TRIGGERS } from '../src/service.js';
import { meterExternalId } from '../src/devices/meter.js';
import {
  DAY_START,
  DYNAMIC_METERS,
  EAN_DYNAMIC,
  EAN_GAS,
  HOUR,
  createService,
  fakeClient,
  marketDay,
} from './fixtures.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function assertDeclaredOutputs(key, outputs) {
  const declared = declarationOf('scene_actions', key).outputs;
  assert.deepEqual(Object.keys(outputs).sort(), keysOf(declared).sort(), `${key}: outputs`);
  for (const output of declared) {
    const value = outputs[output.key];
    const type = output.type === 'number' ? 'number' : output.type;
    assert.equal(typeof value, type, `${key}.${output.key} must be a ${output.type}`);
  }
}

function dynamicService(options = {}) {
  return createService({ client: fakeClient({ meters: DYNAMIC_METERS }), ...options });
}

test('refresh_prices reads everything and returns the declared outputs', async () => {
  const gladys = createFakeGladys();
  const { service, client } = createService();
  const outputs = await SCENE_ACTIONS.refresh_prices(gladys, { fields: {}, service });
  assert.deepEqual(outputs, { meters: 2, dynamic_meters: 0 });
  assertDeclaredOutputs('refresh_prices', outputs);
  await SCENE_ACTIONS.refresh_prices(gladys, { fields: {}, service });
  assert.equal(client.calls, 2, 'a refresh is forced');
  assert.ok(gladys.fake.states.length > 0, 'the prices are published');
});

test('get_current_price of a dynamic meter gives the hour, its level and the next one', async () => {
  const gladys = createFakeGladys();
  const { service } = dynamicService();
  await service.sync(gladys);
  const outputs = await SCENE_ACTIONS.get_current_price(gladys, {
    fields: { device: meterExternalId(gladys, EAN_DYNAMIC) },
    service,
  });
  assert.deepEqual(outputs, {
    available: true,
    price: 0.02162,
    level: 'low',
    next_price: 0.01102,
    dynamic: true,
  });
  assertDeclaredOutputs('get_current_price', outputs);
});

test('get_current_price of a fixed/variable meter gives its main rate', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  await service.sync(gladys);
  const outputs = await SCENE_ACTIONS.get_current_price(gladys, {
    fields: { device: meterExternalId(gladys, EAN_GAS) },
    service,
  });
  assert.deepEqual(outputs, {
    available: true,
    price: 0.044,
    level: '',
    next_price: 0,
    dynamic: false,
  });
  assertDeclaredOutputs('get_current_price', outputs);
});

test('an unknown meter fails the action', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  await assert.rejects(
    SCENE_ACTIONS.get_current_price(gladys, { fields: { device: 'nope' }, service }),
    /Unknown Luminus meter/,
  );
});

test('find_cheapest_hours finds the cheapest block ahead', async () => {
  const gladys = createFakeGladys();
  const { service } = dynamicService({ now: DAY_START + 8 * HOUR + 20 * 60 * 1000 });
  const outputs = await SCENE_ACTIONS.find_cheapest_hours(gladys, {
    fields: { device: meterExternalId(gladys, EAN_DYNAMIC), duration: 2 },
    service,
  });
  assert.deepEqual(outputs, {
    found: true,
    start_time: '10:00',
    end_time: '12:00',
    start_date: new Date(DAY_START + 10 * HOUR).toISOString(),
    average_price: 0.01632,
  });
  assertDeclaredOutputs('find_cheapest_hours', outputs);
});

test('find_cheapest_hours answers found: false on a fixed/variable meter', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  const outputs = await SCENE_ACTIONS.find_cheapest_hours(gladys, {
    fields: { device: meterExternalId(gladys, EAN_GAS), duration: 3 },
    service,
  });
  assert.equal(outputs.found, false);
  assertDeclaredOutputs('find_cheapest_hours', outputs);
});

test('every trigger data only carries keys the trigger declares', async () => {
  const gladys = createFakeGladys();
  let withTomorrow = false;
  const market = () =>
    withTomorrow ? [...marketDay(), ...marketDay(DAY_START + 24 * HOUR)] : marketDay();
  const client = fakeClient({
    meters: { meters: [...DYNAMIC_METERS.meters, { ean: EAN_GAS, energyType: 'Gas' }] },
  });
  const { service, clock } = createService({ client, market });
  const device = { external_id: meterExternalId(gladys, EAN_DYNAMIC) };
  await service.poll(gladys, device);
  clock.now = DAY_START + 16 * HOUR + 10 * 60 * 1000; // contracts due again (6 h)
  withTomorrow = true;
  client.prices[EAN_GAS].prices.single.single.rate = 5;
  await service.poll(gladys, device);

  const fired = new Set(gladys.fake.sceneEvents.map((event) => event.key));
  assert.deepEqual([...fired].sort(), Object.values(SCENE_TRIGGERS).sort(), 'all fired');
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = declarationOf('scene_triggers', key);
    // The core keeps the `fields` keys (filters) and the `variables` keys
    // (exposed to the scene): any other key would be silently dropped.
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [name, value] of Object.entries(data)) {
      assert.ok(declared.includes(name), `${key}: data.${name} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${name} primitive`);
    }
    assert.match(data.device, /^ext:/, 'a "source": "devices" filter stores an external id');
    const level = trigger.fields.find((field) => field.key === 'level');
    if (level) {
      assert.ok(level.options.some((option) => option.value === data.level));
    }
  }
});
