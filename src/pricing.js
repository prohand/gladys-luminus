// -----------------------------------------------------------------------------
// Luminus pricing: pure functions, no network.
//
// My Luminus describes every rate of a contract as
//   { rate: 9.31, formula: "0.0010881 x Belpex RLP M [67.52] + 0.014342" }
// where `rate` is the price of the current month in c€/kWh, VAT included, and
// `formula` the tariff formula, VAT excluded, applied to a market index in
// €/MWh (Belpex for electricity, TTF for gas). The check holds on the figures
// above: (0.0010881 × 67.52 + 0.014342) × 1.06 = 0.0931 €/kWh.
//
// A dynamic contract applies the same kind of formula to the HOURLY Belgian
// day-ahead price instead of a monthly average: `dynamicPrice` turns one
// market hour into the price the customer pays.
// -----------------------------------------------------------------------------

import { brusselsDate } from './time.js';

// Belgian VAT on household electricity and gas. The `rate` values of My
// Luminus include it, its formulas do not.
export const VAT_RATE = 0.06;

// Contract modes of the `electricity_contract` setting.
export const CONTRACT_MODES = { AUTO: 'auto', DYNAMIC: 'dynamic', STANDARD: 'standard' };

// Price levels of a dynamic hour, relative to the other hours of its day.
export const PRICE_LEVELS = { NEGATIVE: 'negative', LOW: 'low', NORMAL: 'normal', HIGH: 'high' };

// Readable names of the rate keys My Luminus uses (single, dual, exclusive
// night, SmartFlex seasonal), for the feature names. An unknown key still
// gets a name, built from its camelCase.
const RATE_NAMES = {
  single: 'Single rate',
  dualDay: 'Day rate',
  dualNight: 'Night rate',
  exclusiveNight: 'Exclusive night rate',
  peak: 'Peak rate',
  offPeak: 'Off-peak rate',
  superOffPeak: 'Super off-peak rate',
};

const FORMULA_PATTERN =
  /^\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(.*?)\s*(?:\[\s*-?\d+(?:[.,]\d+)?\s*\])?\s*(?:([+-])\s*(\d+(?:[.,]\d+)?))?\s*$/i;

const toNumber = (text) => Number(String(text).replace(',', '.'));

/**
 * Parse a Luminus tariff formula ("0.0010881 x Belpex RLP M [67.52] + 0.014342").
 * The factor applies to an index in €/MWh and gives €/kWh, VAT excluded.
 * @param {string | undefined | null} formula
 * @returns {{ factor: number, offset: number, index: string } | null}
 */
export function parseFormula(formula) {
  if (typeof formula !== 'string' || formula.trim() === '') {
    return null;
  }
  const match = formula.match(FORMULA_PATTERN);
  if (!match) {
    return null;
  }
  const [, factor, index, sign, offset] = match;
  const parsed = {
    factor: toNumber(factor),
    offset: offset === undefined ? 0 : toNumber(offset) * (sign === '-' ? -1 : 1),
    index: index.trim(),
  };
  if (!Number.isFinite(parsed.factor) || !Number.isFinite(parsed.offset) || parsed.index === '') {
    return null;
  }
  return parsed;
}

/** Round a price to 5 decimals (a tenth of a thousandth of a euro). */
export const roundPrice = (value) => Math.round(value * 100000) / 100000;

/**
 * Price paid for one market hour, VAT included, in €/kWh.
 * @param {{ factor: number, offset: number }} formula
 * @param {number} marketPrice day-ahead price in €/MWh
 */
export function dynamicPrice(formula, marketPrice) {
  return roundPrice((formula.factor * marketPrice + formula.offset) * (1 + VAT_RATE));
}

/** `dualDay` → `dual_day`: the stable part of a feature external id. */
export function snakeCase(key) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase();
}

/** Readable name of a rate key: `injectionDualDay` → "Injection day rate". */
export function rateName(key) {
  if (key.startsWith('injection') && key.length > 'injection'.length) {
    const base = key.charAt('injection'.length).toLowerCase() + key.slice('injection'.length + 1);
    return `Injection ${rateName(base).toLowerCase()}`;
  }
  if (RATE_NAMES[key]) {
    return RATE_NAMES[key];
  }
  const words = snakeCase(key).replace(/_/g, ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} rate`;
}

/** Kind of a My Luminus `energyType` ("Electricity (Seasonal)" is electricity). */
export function energyKind(energyType) {
  const text = String(energyType ?? '').toLowerCase();
  if (text.startsWith('electric')) {
    return 'electricity';
  }
  if (text.startsWith('gas')) {
    return 'gas';
  }
  return 'other';
}

/**
 * Turn the two My Luminus answers about one EAN — its entry in
 * `meter-readings/available-sources` and its `price-information` — into the
 * meter the integration works with.
 *
 * @param {{ ean: string, energyType?: string }} source
 * @param {object} info the price-information answer
 * @param {{ electricity_contract: string, dynamic_formula: string }} config
 */
export function normalizeMeter(source, info, config) {
  const seasonal = info?.seasonalPrices;
  const prices = { ...(info?.prices ?? {}) };
  if (seasonal && Object.keys(seasonal).length > 0) {
    prices.seasonal = seasonal;
  }
  // The meter type in use: SmartFlex publishes `seasonalPrices`, the others
  // the active register layout (single, dual...) among all the layouts priced.
  const preferred = seasonal ? 'seasonal' : info?.activeMeterType;
  const meterType = prices[preferred] ? preferred : Object.keys(prices)[0];
  const table = prices[meterType] ?? {};

  const kind = energyKind(source.energyType);
  const override = parseFormula(config.dynamic_formula);
  const rates = [];
  let fixedFee = null;
  for (const [key, value] of Object.entries(table)) {
    const rate = Number(value?.rate);
    if (key === 'fixed') {
      fixedFee = Number.isFinite(rate) ? rate : null;
      continue;
    }
    const injection = key.startsWith('injection');
    rates.push({
      key,
      featureKey: `price_${snakeCase(key)}`,
      name: rateName(key),
      injection,
      // c€/kWh → €/kWh
      price: Number.isFinite(rate) ? roundPrice(rate / 100) : null,
      // The override only replaces the offtake formulas: an injection
      // formula of a dynamic contract is kept as Luminus gives it.
      formula: (!injection && override) || parseFormula(value?.formula),
    });
  }

  const productName = String(info?.productName ?? '').trim();
  const wantsDynamic =
    kind === 'electricity' &&
    (config.electricity_contract === CONTRACT_MODES.DYNAMIC ||
      (config.electricity_contract === CONTRACT_MODES.AUTO && /dynami/i.test(productName)));
  // Without a formula there is nothing to apply the hourly market to: the
  // meter then stays priced like a variable contract.
  const dynamic = wantsDynamic && rates.some((rate) => !rate.injection && rate.formula);

  return {
    ean: String(source.ean),
    energyType: String(source.energyType ?? ''),
    kind,
    productName,
    meterType: meterType ?? null,
    fixedFee,
    rates,
    dynamic,
    wantsDynamic,
  };
}

/** The offtake rate that represents a meter (its first non-injection one). */
export function mainRate(meter) {
  return meter.rates.find((rate) => !rate.injection) ?? meter.rates[0] ?? null;
}

/**
 * Hourly prices of a dynamic rate, from the market hours.
 * @param {{ formula: object }} rate
 * @param {{ start: number, price: number }[]} marketHours
 * @returns {{ start: number, price: number }[]}
 */
export function hourlyPrices(rate, marketHours) {
  if (!rate?.formula) {
    return [];
  }
  return marketHours.map((hour) => ({
    start: hour.start,
    price: dynamicPrice(rate.formula, hour.price),
  }));
}

/**
 * Level of one hour among the hours of the same Belgian day: negative, or
 * low / normal / high by thirds of the day.
 */
export function priceLevel(hours, start) {
  const hour = hours.find((entry) => entry.start === start);
  if (!hour) {
    return null;
  }
  if (hour.price < 0) {
    return PRICE_LEVELS.NEGATIVE;
  }
  const day = brusselsDate(start);
  const sorted = hours
    .filter((entry) => brusselsDate(entry.start) === day)
    .map((entry) => entry.price)
    .sort((a, b) => a - b);
  if (sorted.length < 3) {
    return PRICE_LEVELS.NORMAL;
  }
  const third = Math.ceil(sorted.length / 3);
  if (hour.price <= sorted[third - 1]) {
    return PRICE_LEVELS.LOW;
  }
  if (hour.price >= sorted[sorted.length - third]) {
    return PRICE_LEVELS.HIGH;
  }
  return PRICE_LEVELS.NORMAL;
}

/** min / max / average of a list of hourly prices, and the cheapest hour. */
export function summarize(hours) {
  if (hours.length === 0) {
    return null;
  }
  let cheapest = hours[0];
  let dearest = hours[0];
  let total = 0;
  for (const hour of hours) {
    total += hour.price;
    if (hour.price < cheapest.price) cheapest = hour;
    if (hour.price > dearest.price) dearest = hour;
  }
  return {
    min: cheapest.price,
    max: dearest.price,
    average: roundPrice(total / hours.length),
    cheapest,
    dearest,
  };
}

/**
 * Cheapest block of `duration` consecutive hours starting at or after the
 * hour of `from`, among the known hourly prices.
 * @returns {{ start: number, end: number, average: number } | null}
 */
export function cheapestWindow(hours, duration, from) {
  const HOUR = 60 * 60 * 1000;
  const firstStart = Math.floor(from / HOUR) * HOUR;
  const usable = hours.filter((hour) => hour.start >= firstStart).sort((a, b) => a.start - b.start);
  let best = null;
  for (let i = 0; i + duration <= usable.length; i += 1) {
    const block = usable.slice(i, i + duration);
    // Only truly consecutive hours (a gap in the data breaks the block).
    if (block.at(-1).start - block[0].start !== (duration - 1) * HOUR) {
      continue;
    }
    const average = block.reduce((sum, hour) => sum + hour.price, 0) / duration;
    if (!best || average < best.average) {
      best = { start: block[0].start, end: block.at(-1).start + HOUR, average };
    }
  }
  return best && { ...best, average: roundPrice(best.average) };
}
