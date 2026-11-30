// -----------------------------------------------------------------------------
// Shared test data: My Luminus answers shaped like the real ones (taken from
// the Home Assistant integration "My Luminus - Pricing"), a fake client, and
// market hours. No network anywhere.
// -----------------------------------------------------------------------------

import { LuminusService } from '../src/service.js';

export const EAN_ELECTRICITY = '541448800000000001';
export const EAN_GAS = '541448800000000002';
export const EAN_DYNAMIC = '541448800000000003';

export const METERS = {
  meters: [
    {
      ean: EAN_ELECTRICITY,
      energyType: 'Electricity',
      sources: [{ sourceProvider: 'SAP' }],
    },
    { ean: EAN_GAS, energyType: 'Gas', sources: [{ sourceProvider: 'SAP' }] },
  ],
};

export const PRICE_INFORMATION = {
  [EAN_ELECTRICITY]: {
    productName: 'Luminus Elektriciteit',
    activeMeterType: 'dual',
    prices: {
      single: {
        fixed: { rate: 25 },
        single: { rate: 9.31, formula: '0.0010881 x Belpex RLP M [67.52] + 0.014342' },
        injectionSingle: { rate: 2.62, formula: '0.0006444 x Belpex M INJ [65.33] - 0.0159' },
      },
      dual: {
        fixed: { rate: 25 },
        dualDay: { rate: 10.93, formula: '0.001261 x Belpex RLP M [67.52] + 0.0179388' },
        dualNight: { rate: 7.99, formula: '0.000943 x Belpex RLP M [67.52] + 0.0116652' },
        injectionDualDay: { rate: 3.6, formula: '0.0007944 x Belpex M INJ [65.33] - 0.0159' },
        injectionDualNight: { rate: 1.12, formula: '0.0004144 x Belpex M INJ [65.33] - 0.0159' },
      },
    },
    promotionsContent: [],
  },
  [EAN_GAS]: {
    productName: 'Luminus Gas',
    activeMeterType: 'single',
    prices: {
      single: {
        fixed: { rate: 20 },
        single: { rate: 4.4, formula: '0.001 x TTF DAH RLP M [36.167] + 0.0053' },
      },
    },
    promotionsContent: [],
  },
  [EAN_DYNAMIC]: {
    productName: 'Luminus Dynamic Elektriciteit',
    activeMeterType: 'single',
    prices: {
      single: {
        fixed: { rate: 100.7 },
        single: { rate: 11.2, formula: '0.001 x Belpex H [80.12] + 0.0204' },
        injectionSingle: { rate: 2.4, formula: '0.001 x Belpex H [80.12] - 0.0158' },
      },
    },
    promotionsContent: [],
  },
};

export const DYNAMIC_METERS = {
  meters: [{ ean: EAN_DYNAMIC, energyType: 'Electricity', sources: [] }],
};

/** A client answering from the fixtures; `calls` counts the reads. */
export function fakeClient({ meters = METERS, prices = PRICE_INFORMATION } = {}) {
  const client = {
    calls: 0,
    meters,
    prices: structuredClone(prices),
    async getMeters() {
      client.calls += 1;
      return client.meters.meters;
    },
    async getPriceInformation(ean) {
      return client.prices[ean];
    },
  };
  return client;
}

// 2026-06-15 (Brussels summer time, UTC+2): midnight is 22:00Z the day before.
export const DAY_START = Date.parse('2026-06-14T22:00:00Z');
export const HOUR = 60 * 60 * 1000;

/** 24 hourly market prices (€/MWh) from `start`: 100, 90, ..., then up again. */
export function marketDay(start = DAY_START, prices) {
  const values = prices ?? Array.from({ length: 24 }, (_, i) => (i < 12 ? 100 - i * 10 : i * 5));
  return values.map((price, i) => ({ start: start + i * HOUR, price }));
}

/** A service with a fake client, a fake market and a settable clock. */
export function createService({
  client = fakeClient(),
  market = () => marketDay(),
  now = DAY_START + 10 * HOUR + 5 * 60 * 1000,
  config = { email: 'user@example.com', password: 'secret' },
} = {}) {
  const clock = { now };
  const marketCalls = [];
  const service = new LuminusService({
    createClient: () => client,
    fetchMarket: async (range) => {
      marketCalls.push(range);
      return market(range);
    },
    now: () => clock.now,
  });
  service.setConfig(config);
  return { service, client, clock, marketCalls };
}
