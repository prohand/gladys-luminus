import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTRACT_MODES,
  PRICE_LEVELS,
  cheapestWindow,
  dynamicPrice,
  energyKind,
  mainRate,
  normalizeMeter,
  parseFormula,
  priceLevel,
  rateName,
  snakeCase,
  summarize,
} from '../src/pricing.js';
import { normalizeConfig } from '../src/config.js';
import {
  DAY_START,
  EAN_DYNAMIC,
  EAN_ELECTRICITY,
  EAN_GAS,
  HOUR,
  PRICE_INFORMATION,
  marketDay,
} from './fixtures.js';

const config = normalizeConfig();

test('parseFormula reads the Luminus tariff formulas', () => {
  assert.deepEqual(parseFormula('0.0010881 x Belpex RLP M [67.52] + 0.014342'), {
    factor: 0.0010881,
    offset: 0.014342,
    index: 'Belpex RLP M',
  });
  assert.deepEqual(parseFormula('0.0006444 x Belpex M INJ [65.33] - 0.0159'), {
    factor: 0.0006444,
    offset: -0.0159,
    index: 'Belpex M INJ',
  });
  assert.deepEqual(parseFormula('0,001 × Belpex DAH-H + 0,0145'), {
    factor: 0.001,
    offset: 0.0145,
    index: 'Belpex DAH-H',
  });
  assert.deepEqual(parseFormula('0.001 x Belpex'), { factor: 0.001, offset: 0, index: 'Belpex' });
});

test('parseFormula refuses what is not a formula', () => {
  for (const text of [undefined, null, '', 'fixed price', '12.5', 'x Belpex + 1']) {
    assert.equal(parseFormula(text), null, String(text));
  }
});

test('the formula and the VAT give back the monthly rate of My Luminus', () => {
  // (0.0010881 × 67.52 + 0.014342) × 1.06 = 0.0931 €/kWh: the 9.31 c€ shown.
  const formula = parseFormula('0.0010881 x Belpex RLP M [67.52] + 0.014342');
  assert.equal(Math.round(dynamicPrice(formula, 67.52) * 10000) / 10000, 0.0931);
});

test('a negative market price gives a negative price', () => {
  assert.ok(dynamicPrice({ factor: 0.001, offset: 0.01 }, -50) < 0);
});

test('rate keys become stable feature keys and readable names', () => {
  assert.equal(snakeCase('dualDay'), 'dual_day');
  assert.equal(snakeCase('injectionSuperOffPeak'), 'injection_super_off_peak');
  assert.equal(rateName('dualNight'), 'Night rate');
  assert.equal(rateName('injectionDualDay'), 'Injection day rate');
  assert.equal(rateName('somethingNew'), 'Something new rate');
});

test('energyKind reads the My Luminus energy types', () => {
  assert.equal(energyKind('Electricity'), 'electricity');
  assert.equal(energyKind('Electricity (Seasonal)'), 'electricity');
  assert.equal(energyKind('Gas'), 'gas');
  assert.equal(energyKind(undefined), 'other');
});

test('normalizeMeter keeps the rates of the active meter layout', () => {
  const meter = normalizeMeter(
    { ean: EAN_ELECTRICITY, energyType: 'Electricity' },
    PRICE_INFORMATION[EAN_ELECTRICITY],
    config,
  );
  assert.equal(meter.meterType, 'dual');
  assert.equal(meter.fixedFee, 25);
  assert.deepEqual(
    meter.rates.map((rate) => [rate.featureKey, rate.price, rate.injection]),
    [
      ['price_dual_day', 0.1093, false],
      ['price_dual_night', 0.0799, false],
      ['price_injection_dual_day', 0.036, true],
      ['price_injection_dual_night', 0.0112, true],
    ],
  );
  assert.equal(meter.dynamic, false, 'a monthly-indexed product is not dynamic');
  assert.equal(mainRate(meter).key, 'dualDay');
});

test('normalizeMeter picks the SmartFlex seasonal rates', () => {
  const meter = normalizeMeter(
    { ean: '1', energyType: 'Electricity (Seasonal)' },
    {
      productName: 'Luminus SmartFlex',
      activeMeterType: 'dual',
      seasonalPrices: {
        fixed: { rate: 65 },
        peak: { rate: 13.66 },
        offPeak: { rate: 11.73 },
        superOffPeak: { rate: 6.12 },
      },
    },
    config,
  );
  assert.equal(meter.meterType, 'seasonal');
  assert.deepEqual(
    meter.rates.map((rate) => rate.featureKey),
    ['price_peak', 'price_off_peak', 'price_super_off_peak'],
  );
});

test('a dynamic product is detected from its name, electricity only', () => {
  const dynamic = normalizeMeter(
    { ean: EAN_DYNAMIC, energyType: 'Electricity' },
    PRICE_INFORMATION[EAN_DYNAMIC],
    config,
  );
  assert.equal(dynamic.dynamic, true);
  const gas = normalizeMeter(
    { ean: EAN_GAS, energyType: 'Gas' },
    { ...PRICE_INFORMATION[EAN_GAS], productName: 'Luminus Dynamic Gas' },
    config,
  );
  assert.equal(gas.dynamic, false);
});

test('the electricity_contract setting forces or disables the dynamic pricing', () => {
  const source = { ean: EAN_ELECTRICITY, energyType: 'Electricity' };
  const info = PRICE_INFORMATION[EAN_ELECTRICITY];
  const forced = normalizeMeter(
    source,
    info,
    normalizeConfig({ electricity_contract: CONTRACT_MODES.DYNAMIC }),
  );
  assert.equal(forced.dynamic, true);
  const disabled = normalizeMeter(
    { ean: EAN_DYNAMIC, energyType: 'Electricity' },
    PRICE_INFORMATION[EAN_DYNAMIC],
    normalizeConfig({ electricity_contract: CONTRACT_MODES.STANDARD }),
  );
  assert.equal(disabled.dynamic, false);
});

test('a dynamic contract without formula stays priced monthly, unless one is given', () => {
  const source = { ean: EAN_DYNAMIC, energyType: 'Electricity' };
  const info = { productName: 'Luminus Dynamic', prices: { single: { single: { rate: 10 } } } };
  const without = normalizeMeter(source, info, config);
  assert.equal(without.wantsDynamic, true);
  assert.equal(without.dynamic, false);
  const withFormula = normalizeMeter(
    source,
    info,
    normalizeConfig({ dynamic_formula: '0.00102 x Belpex + 0.0145' }),
  );
  assert.equal(withFormula.dynamic, true);
  assert.deepEqual(withFormula.rates[0].formula, {
    factor: 0.00102,
    offset: 0.0145,
    index: 'Belpex',
  });
});

test('priceLevel ranks an hour among the hours of its day', () => {
  const hours = marketDay();
  assert.equal(priceLevel(hours, DAY_START + 11 * HOUR), PRICE_LEVELS.NEGATIVE);
  assert.equal(priceLevel(hours, DAY_START + 10 * HOUR), PRICE_LEVELS.LOW); // 0 €/MWh
  assert.equal(priceLevel(hours, DAY_START), PRICE_LEVELS.HIGH); // 100 €/MWh
  assert.equal(priceLevel(hours, DAY_START + 14 * HOUR), PRICE_LEVELS.NORMAL); // 70 €/MWh
  assert.equal(priceLevel(hours, DAY_START + 99 * HOUR), null);
});

test('summarize finds the cheapest and the dearest hour', () => {
  const summary = summarize(marketDay());
  assert.equal(summary.min, -10);
  assert.equal(summary.max, 115);
  assert.equal(summary.cheapest.start, DAY_START + 11 * HOUR);
  assert.equal(summarize([]), null);
});

test('cheapestWindow finds the cheapest consecutive block ahead', () => {
  const hours = marketDay();
  const window = cheapestWindow(hours, 2, DAY_START + 8 * HOUR + 30 * 60 * 1000);
  // 0 and -10 €/MWh at 10:00 and 11:00.
  assert.deepEqual(window, {
    start: DAY_START + 10 * HOUR,
    end: DAY_START + 12 * HOUR,
    average: -5,
  });
  assert.equal(cheapestWindow(hours, 3, DAY_START + 22 * HOUR), null, 'not enough hours left');
});

test('cheapestWindow never spans a gap in the data', () => {
  const hours = marketDay().filter((hour) => hour.start !== DAY_START + 11 * HOUR);
  const window = cheapestWindow(hours, 2, DAY_START);
  assert.notEqual(window.start, DAY_START + 10 * HOUR);
});
