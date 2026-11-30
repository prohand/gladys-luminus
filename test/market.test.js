import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MARKET_URL, fetchDayAheadPrices, toHourly } from '../src/market.js';
import { DAY_START, HOUR } from './fixtures.js';

const QUARTER = 15 * 60;

test('toHourly averages the quarter-hours of each hour', () => {
  const start = DAY_START / 1000;
  const seconds = Array.from({ length: 8 }, (_, i) => start + i * QUARTER);
  const prices = [100, 110, 120, 130, 50, null, 70, 60];
  assert.deepEqual(toHourly(seconds, prices), [
    { start: DAY_START, price: 115 },
    { start: DAY_START + HOUR, price: 60 },
  ]);
});

test('toHourly keeps hourly data as it is and skips the unpublished slots', () => {
  const start = DAY_START / 1000;
  assert.deepEqual(toHourly([start, start + 3600], [42.5, null]), [
    { start: DAY_START, price: 42.5 },
  ]);
});

test('fetchDayAheadPrices asks the BE bidding zone for the Belgian dates', async () => {
  const requests = [];
  const fetch = async (url) => {
    requests.push(url);
    return new Response(
      JSON.stringify({ unix_seconds: [DAY_START / 1000], price: [80], unit: 'EUR / MWh' }),
      { status: 200 },
    );
  };
  const hours = await fetchDayAheadPrices({ from: '2026-06-15', to: '2026-06-16', fetch });
  assert.deepEqual(hours, [{ start: DAY_START, price: 80 }]);
  const url = new URL(requests[0]);
  assert.equal(`${url.origin}${url.pathname}`, MARKET_URL);
  assert.equal(url.searchParams.get('bzn'), 'BE');
  assert.equal(url.searchParams.get('start'), '2026-06-15');
  assert.equal(url.searchParams.get('end'), '2026-06-16');
});

test('fetchDayAheadPrices fails on an HTTP error or an unexpected answer', async () => {
  await assert.rejects(
    fetchDayAheadPrices({
      from: 'a',
      to: 'b',
      fetch: async () => new Response('busy', { status: 503 }),
    }),
    /HTTP 503/,
  );
  await assert.rejects(
    fetchDayAheadPrices({
      from: 'a',
      to: 'b',
      fetch: async () => new Response('{}', { status: 200 }),
    }),
    /unexpected/,
  );
});
