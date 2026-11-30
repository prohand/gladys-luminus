// -----------------------------------------------------------------------------
// Belgian day-ahead market prices (the "Belpex" index of the dynamic
// contracts).
//
// Source: the public Energy-Charts API of Fraunhofer ISE (no account, no key),
// bidding zone BE, which republishes the EPEX SPOT day-ahead results (data
// CC BY 4.0, Bundesnetzagentur | SMARD.de). The next day's prices are known
// around 13:00 Belgian time.
//
// Since October 2025 the day-ahead market trades quarter-hours: the quarters
// are averaged per hour, the hourly prices the dynamic contracts are shown
// with.
// -----------------------------------------------------------------------------

import { hourStart } from './time.js';

export const MARKET_URL = 'https://api.energy-charts.info/price';
const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Average market slots per hour.
 * @param {number[]} unixSeconds slot starts
 * @param {(number | null)[]} prices €/MWh, null for a slot not published yet
 * @returns {{ start: number, price: number }[]} hours sorted by start
 */
export function toHourly(unixSeconds, prices) {
  const hours = new Map();
  unixSeconds.forEach((seconds, index) => {
    const price = prices[index];
    if (!Number.isFinite(seconds) || typeof price !== 'number' || !Number.isFinite(price)) {
      return;
    }
    const start = hourStart(seconds * 1000);
    const hour = hours.get(start) ?? { total: 0, count: 0 };
    hour.total += price;
    hour.count += 1;
    hours.set(start, hour);
  });
  return [...hours.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, { total, count }]) => ({
      start,
      price: Math.round((total / count) * 100) / 100,
    }));
}

/**
 * Hourly day-ahead prices of Belgium between two Belgian dates (inclusive).
 * @param {{ from: string, to: string, fetch?: typeof fetch }} options
 */
export async function fetchDayAheadPrices({ from, to, fetch: fetchImpl = globalThis.fetch }) {
  const url = `${MARKET_URL}?${new URLSearchParams({ bzn: 'BE', start: from, end: to })}`;
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Day-ahead prices: HTTP ${response.status}`);
  }
  const data = await response.json();
  if (!Array.isArray(data?.unix_seconds) || !Array.isArray(data?.price)) {
    throw new Error('Day-ahead prices: unexpected answer');
  }
  return toHourly(data.unix_seconds, data.price);
}
