import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildDiscoveredDevices, findMeterByExternalId } from '../src/devices/index.js';
import { FIXED_FEE_FEATURE, meterExternalId, meterStates } from '../src/devices/meter.js';
import { normalizeMeter } from '../src/pricing.js';
import { normalizeConfig } from '../src/config.js';
import { EAN_DYNAMIC, EAN_ELECTRICITY, EAN_GAS, METERS, PRICE_INFORMATION } from './fixtures.js';

const gladys = createFakeGladys();
const config = normalizeConfig();
const meters = [...METERS.meters, { ean: EAN_DYNAMIC, energyType: 'Electricity' }].map((source) =>
  normalizeMeter(source, PRICE_INFORMATION[source.ean], config),
);

test('one device per meter, keyed on the EAN', () => {
  const devices = buildDiscoveredDevices(gladys, meters);
  assert.equal(devices.length, 3);
  assert.equal(devices[0].external_id, gladys.externalIds('meter', EAN_ELECTRICITY).device);
  assert.equal(new Set(devices.map((d) => d.external_id)).size, 3, 'unique external ids');
  assert.match(devices[0].name, /electricity 541448800000000001/);
  assert.match(devices[1].name, /gas/);
});

test('Gladys accepts the discovery payload', async () => {
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, meters));
  assert.equal(fresh.fake.discoveredDevices.length, 3);
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, meters)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('price features are read-only euro amounts from the SDK constants', () => {
  const [electricity] = buildDiscoveredDevices(gladys, meters);
  const ids = gladys.externalIds('meter', EAN_ELECTRICITY);
  assert.deepEqual(
    electricity.features.map((feature) => feature.external_id),
    [
      ids.feature('price_dual_day'),
      ids.feature('price_dual_night'),
      ids.feature('price_injection_dual_day'),
      ids.feature('price_injection_dual_night'),
      ids.feature(FIXED_FEE_FEATURE),
    ],
  );
  for (const feature of electricity.features) {
    assert.equal(feature.category, DEVICE_FEATURE_CATEGORIES.CURRENCY);
    assert.equal(feature.type, DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL);
    assert.equal(feature.unit, DEVICE_FEATURE_UNITS.EURO);
    assert.equal(feature.read_only, true);
  }
});

test('meters are polled every minute', () => {
  for (const device of buildDiscoveredDevices(gladys, meters)) {
    assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
    assert.equal(device.should_poll, true);
  }
});

test('device params say the product and the contract kind', () => {
  const devices = buildDiscoveredDevices(gladys, meters);
  const param = (device, name) => device.params.find((p) => p.name === name).value;
  assert.equal(param(devices[0], 'product'), 'Luminus Elektriciteit');
  assert.equal(param(devices[0], 'contract'), 'fixed-variable');
  assert.equal(param(devices[2], 'contract'), 'dynamic');
  for (const device of devices) {
    for (const p of device.params) assert.equal(typeof p.value, 'string');
  }
});

test('meterStates publishes every known price and the fixed fee', () => {
  const gas = meters.find((meter) => meter.ean === EAN_GAS);
  const ids = gladys.externalIds('meter', EAN_GAS);
  assert.deepEqual(
    meterStates(gladys, gas, (rate) => rate.price),
    [
      { device_feature_external_id: ids.feature('price_single'), state: 0.044 },
      { device_feature_external_id: ids.feature(FIXED_FEE_FEATURE), state: 20 },
    ],
  );
  const unknown = meterStates(gladys, gas, () => null);
  assert.equal(unknown.length, 1, 'an unknown price is not published');
});

test('findMeterByExternalId routes a device back to its meter', () => {
  const id = meterExternalId(gladys, EAN_GAS);
  assert.equal(findMeterByExternalId(gladys, meters, id).ean, EAN_GAS);
  assert.equal(findMeterByExternalId(gladys, meters, 'nope'), undefined);
});
