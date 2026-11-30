import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { RETRY_MS, SCENE_TRIGGERS } from '../src/service.js';
import { LuminusAuthError } from '../src/luminus.js';
import { meterExternalId } from '../src/devices/meter.js';
import {
  DAY_START,
  DYNAMIC_METERS,
  EAN_DYNAMIC,
  EAN_ELECTRICITY,
  EAN_GAS,
  HOUR,
  createService,
  fakeClient,
  marketDay,
} from './fixtures.js';

const MINUTE = 60 * 1000;

function dynamicSetup(options = {}) {
  return createService({ client: fakeClient({ meters: DYNAMIC_METERS }), ...options });
}

test('the first sync publishes one device per meter and a connected status', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  await service.sync(gladys);
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.external_id),
    [meterExternalId(gladys, EAN_ELECTRICITY), meterExternalId(gladys, EAN_GAS)],
  );
  assert.equal(gladys.fake.connectionStatus.connected, true);
});

test('the market is not read without a dynamic contract', async () => {
  const gladys = createFakeGladys();
  const { service, marketCalls } = createService();
  await service.sync(gladys);
  assert.equal(marketCalls.length, 0);
});

test('contracts are read again only after refresh_hours', async () => {
  const gladys = createFakeGladys();
  const { service, client, clock } = createService();
  await service.sync(gladys);
  clock.now += 5 * HOUR;
  await service.sync(gladys);
  assert.equal(client.calls, 1);
  clock.now += 1 * HOUR;
  await service.sync(gladys);
  assert.equal(client.calls, 2);
});

test('concurrent polls share one read of My Luminus', async () => {
  const gladys = createFakeGladys();
  const { service, client } = createService();
  await Promise.all([service.sync(gladys), service.sync(gladys), service.sync(gladys)]);
  assert.equal(client.calls, 1);
});

test('a poll publishes the prices of its meter, then only what changed', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  const device = { external_id: meterExternalId(gladys, EAN_GAS) };
  assert.equal(await service.poll(gladys, device), true);
  assert.equal(gladys.fake.lastState(`${device.external_id}:price_single`), 0.044);
  assert.equal(gladys.fake.lastState(`${device.external_id}:fixed_fee`), 20);
  const count = gladys.fake.states.length;
  await service.poll(gladys, device);
  assert.equal(gladys.fake.states.length, count, 'nothing changed, nothing sent');
  assert.equal(await service.poll(gladys, { external_id: 'unknown' }), false);
});

test('a dynamic meter publishes the price of the current hour', async () => {
  const gladys = createFakeGladys();
  const { service, clock } = dynamicSetup();
  const device = { external_id: meterExternalId(gladys, EAN_DYNAMIC) };
  await service.poll(gladys, device);
  // 10:05 → market 0 €/MWh: (0.001 × 0 + 0.0204) × 1.06
  assert.equal(gladys.fake.lastState(`${device.external_id}:price_single`), 0.02162);
  clock.now += HOUR;
  await service.poll(gladys, device);
  // 11:05 → market -10 €/MWh: (-0.01 + 0.0204) × 1.06
  assert.equal(gladys.fake.lastState(`${device.external_id}:price_single`), 0.01102);
});

test('price_hour_started fires on each new hour, not after a start', async () => {
  const gladys = createFakeGladys();
  const { service, clock } = dynamicSetup();
  const device = { external_id: meterExternalId(gladys, EAN_DYNAMIC) };
  await service.poll(gladys, device);
  clock.now += 10 * MINUTE;
  await service.poll(gladys, device);
  assert.equal(gladys.fake.sceneEvents.length, 0, 'same hour, first read: nothing');

  clock.now += HOUR;
  await service.poll(gladys, device);
  assert.equal(gladys.fake.sceneEvents.length, 1);
  const [event] = gladys.fake.sceneEvents;
  assert.equal(event.key, SCENE_TRIGGERS.PRICE_HOUR_STARTED);
  assert.deepEqual(event.data, {
    device: device.external_id,
    // -10 €/MWh, still a positive price once the offset is added.
    level: 'low',
    price: 0.01102,
    next_price: 0.08522, // 12:00 → 60 €/MWh
  });
});

test('tomorrow_prices_published fires once when the next day appears', async () => {
  const gladys = createFakeGladys();
  let withTomorrow = false;
  const market = () =>
    withTomorrow ? [...marketDay(), ...marketDay(DAY_START + 24 * HOUR)] : marketDay();
  const { service, clock, marketCalls } = dynamicSetup({ market });

  await service.sync(gladys); // 10:05, today only
  clock.now = DAY_START + 13 * HOUR + MINUTE;
  await service.sync(gladys); // 13:01, still missing
  assert.equal(marketCalls.length, 2);
  assert.equal(gladys.fake.sceneEvents.length, 0);

  clock.now += 5 * MINUTE;
  await service.sync(gladys);
  assert.equal(marketCalls.length, 2, 'waits 15 minutes between two reads');

  withTomorrow = true;
  clock.now += RETRY_MS;
  await service.sync(gladys);
  assert.equal(gladys.fake.sceneEvents.length, 1);
  const [event] = gladys.fake.sceneEvents;
  assert.equal(event.key, SCENE_TRIGGERS.TOMORROW_PRICES_PUBLISHED);
  assert.equal(event.data.device, meterExternalId(gladys, EAN_DYNAMIC));
  assert.equal(event.data.cheapest_hour, '11:00');
  assert.equal(event.data.min_price, 0.01102);
  assert.ok(event.data.max_price > event.data.average_price);

  clock.now += RETRY_MS;
  await service.sync(gladys);
  assert.equal(marketCalls.length, 3, 'tomorrow known: no more reads');
});

test('contract_prices_changed fires when a fixed/variable rate moves', async () => {
  const gladys = createFakeGladys();
  const { service, client, clock } = createService();
  await service.sync(gladys);
  assert.equal(gladys.fake.sceneEvents.length, 0, 'not on the first read');

  client.prices[EAN_GAS].prices.single.single.rate = 4.9;
  clock.now += 6 * HOUR;
  await service.sync(gladys);
  assert.equal(gladys.fake.sceneEvents.length, 1);
  assert.deepEqual(gladys.fake.sceneEvents[0], {
    key: SCENE_TRIGGERS.CONTRACT_PRICES_CHANGED,
    data: {
      device: meterExternalId(gladys, EAN_GAS),
      product: 'Luminus Gas',
      price: 0.049,
      previous_price: 0.044,
    },
  });
});

test('a refused login is reported in the connection status, then retried later', async () => {
  const gladys = createFakeGladys();
  const client = fakeClient();
  client.getMeters = async () => {
    client.calls += 1;
    throw new LuminusAuthError();
  };
  const { service, clock } = createService({ client });
  await service.sync(gladys);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /refused/);
  await service.sync(gladys);
  assert.equal(client.calls, 1, 'no new attempt before 15 minutes');
  clock.now += RETRY_MS;
  await service.sync(gladys);
  assert.equal(client.calls, 2);
});

test('a forced refresh rethrows the failure', async () => {
  const gladys = createFakeGladys();
  const client = fakeClient();
  client.getMeters = async () => {
    throw new Error('network down');
  };
  const { service } = createService({ client });
  await assert.rejects(service.sync(gladys, { force: true }), /network down/);
});

test('without credentials, the status asks for them', async () => {
  const gladys = createFakeGladys();
  const { service } = createService({ config: {} });
  await service.sync(gladys);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /e-mail address and password/);
  assert.ok(gladys.fake.connectionStatus.message.de, 'the message is translated');
});

test('one meter without price information does not hide the others', async () => {
  const gladys = createFakeGladys();
  const client = fakeClient();
  const original = client.getPriceInformation;
  client.getPriceInformation = async (ean) => {
    if (ean === EAN_GAS) throw new Error('HTTP 500');
    return original(ean);
  };
  const { service } = createService({ client });
  await service.sync(gladys);
  assert.deepEqual(
    service.meters.map((meter) => meter.ean),
    [EAN_ELECTRICITY],
  );
});

test('a new contract setting re-prices the meters without a new read', async () => {
  const gladys = createFakeGladys();
  const { service, client } = createService();
  await service.sync(gladys);
  service.setConfig({
    email: 'user@example.com',
    password: 'secret',
    electricity_contract: 'dynamic',
  });
  assert.equal(service.dynamicMeters.length, 1);
  await service.sync(gladys);
  assert.equal(client.calls, 1, 'same credentials: no new read');
  const device = gladys.fake.discoveredDevices.find(
    (d) => d.external_id === meterExternalId(gladys, EAN_ELECTRICITY),
  );
  assert.equal(device.params.find((p) => p.name === 'contract').value, 'dynamic');
});

test('new credentials read the account again', async () => {
  const gladys = createFakeGladys();
  const { service, client } = createService();
  await service.sync(gladys);
  service.setConfig({ email: 'other@example.com', password: 'secret' });
  await service.sync(gladys);
  assert.equal(client.calls, 2);
});
