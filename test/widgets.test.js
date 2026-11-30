import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { PRICES_WIDGET, WIDGETS, WIDGET_ACTIONS, refreshWidgets } from '../src/widgets.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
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

const widget = WIDGETS[PRICES_WIDGET];

const getContent = (gladys, service, settings = {}) =>
  widget.get(gladys, { settings, language: 'en', units: 'metric', service });

function featureIds(gladys, service) {
  return new Set(
    buildDiscoveredDevices(gladys, service.meters).flatMap((device) =>
      device.features.map((feature) => feature.external_id),
    ),
  );
}

function assertLiveTilesExist(gladys, service, content) {
  const ids = featureIds(gladys, service);
  const live = content.components.filter((component) => component.device_feature);
  assert.ok(live.length > 0, 'the widget shows live tiles');
  for (const tile of live) {
    assert.ok(ids.has(tile.device_feature), `unknown feature ${tile.device_feature}`);
  }
}

test('the dynamic content is rendered exactly as sent', async () => {
  const gladys = createFakeGladys();
  const market = () => [...marketDay(), ...marketDay(DAY_START + 24 * HOUR)];
  const { service } = createService({ client: fakeClient({ meters: DYNAMIC_METERS }), market });
  await service.sync(gladys);
  const content = await getContent(gladys, service);
  assert.deepEqual(validateWidgetContent(content), []);
  assertLiveTilesExist(gladys, service, content);
  const chart = content.components.find((component) => component.type === 'chart');
  assert.equal(chart.series[0].points.length, 48, 'today and tomorrow');
  assert.equal(chart.now_marker, true);
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(
    status.items.some((item) => item.value === '11:00'),
    'the cheapest hour',
  );
  assert.ok(content.ttl_seconds >= 60 && content.ttl_seconds <= 3600);
});

test('the fixed/variable content shows the live rates of the chosen meter', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  await service.sync(gladys);
  const content = await getContent(gladys, service, {
    device: meterExternalId(gladys, EAN_GAS),
  });
  assert.deepEqual(validateWidgetContent(content), []);
  assertLiveTilesExist(gladys, service, content);
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(status.items.some((item) => item.value === EAN_GAS));
});

test('without a setting, the widget shows the first meter', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  await service.sync(gladys);
  const content = await getContent(gladys, service);
  const status = content.components.find((component) => component.type === 'status');
  assert.ok(status.items.some((item) => item.value === EAN_ELECTRICITY));
  assert.deepEqual(validateWidgetContent(content), []);
});

test('every text of the contents is translated in the four languages', async () => {
  const gladys = createFakeGladys();
  const { service } = createService({ client: fakeClient({ meters: DYNAMIC_METERS }) });
  await service.sync(gladys);
  const texts = [];
  const collect = (value) => {
    if (value && typeof value === 'object' && 'en' in value) texts.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  collect(await getContent(gladys, service));
  assert.ok(texts.length > 5);
  for (const text of texts) {
    for (const lang of ['en', 'fr', 'de', 'es']) {
      assert.equal(typeof text[lang], 'string', `${text.en}: ${lang}`);
    }
  }
});

test('the empty content invites to configure the account', async () => {
  const gladys = createFakeGladys();
  const { service } = createService({ config: {} });
  const content = await getContent(gladys, service);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.en, /configuration/);
});

test('the refresh button reads My Luminus again and answers a short toast', async () => {
  const gladys = createFakeGladys();
  const { service, client } = createService();
  await service.sync(gladys);
  const content = await getContent(gladys, service);
  const button = content.components.find((component) => component.type === 'button');
  assert.equal(button.action.key, WIDGET_ACTIONS.REFRESH);
  const toast = await widget.action(gladys, {
    actionKey: button.action.key,
    params: {},
    settings: {},
    service,
  });
  assert.equal(client.calls, 2);
  for (const lang of ['en', 'fr', 'de', 'es']) {
    assert.ok(toast[lang].length <= 200, `${lang} toast ≤ 200 characters`);
  }
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const gladys = createFakeGladys();
  const { service } = createService();
  await assert.rejects(
    widget.action(gladys, { actionKey: 'unknown', params: {}, settings: {}, service }),
    /Unknown widget action/,
  );
});

test('refreshWidgets nudges every widget', () => {
  const gladys = createFakeGladys();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});

test('the dynamic tile follows the meter of the setting', async () => {
  const gladys = createFakeGladys();
  const { service } = createService({ client: fakeClient({ meters: DYNAMIC_METERS }) });
  await service.sync(gladys);
  const content = await getContent(gladys, service, {
    device: meterExternalId(gladys, EAN_DYNAMIC),
  });
  const tile = content.components.find((component) => component.device_feature);
  assert.equal(tile.device_feature, `${meterExternalId(gladys, EAN_DYNAMIC)}:price_single`);
});
