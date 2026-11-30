// -----------------------------------------------------------------------------
// One Luminus meter (EAN) = one Gladys device.
//
// Its features are the prices of the contract of that meter, in €/kWh VAT
// included (one per rate: single, day, night, exclusive night, peak…,
// injection), and the annual fixed fee in €. On a dynamic contract the rate
// features follow the hourly market price instead of the monthly rate.
//
// External ids are forever: the device is keyed on the EAN (the 18-digit id
// of the delivery point), each price feature on the rate key My Luminus uses
// (`price_dual_day`...).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'meter';
export const FIXED_FEE_FEATURE = 'fixed_fee';

// Display range of the price features: a dynamic price can be negative,
// none has ever been above 1 €/kWh in Belgium.
const PRICE_MIN = -1;
const PRICE_MAX = 2;
const FIXED_FEE_MAX = 1000;

const KIND_NAMES = { electricity: 'electricity', gas: 'gas', other: 'energy' };

export function meterIds(gladys, ean) {
  return gladys.externalIds(DEVICE_TYPE, ean);
}

export function meterExternalId(gladys, ean) {
  return meterIds(gladys, ean).device;
}

/** Discovery payload of one meter. */
export function buildMeterDevice(gladys, meter) {
  const ids = meterIds(gladys, meter.ean);
  const priceFeatures = meter.rates.map((rate) => ({
    name: `${rate.name} (€/kWh)`,
    external_id: ids.feature(rate.featureKey),
    category: DEVICE_FEATURE_CATEGORIES.CURRENCY,
    type: DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL,
    unit: DEVICE_FEATURE_UNITS.EURO,
    min: PRICE_MIN,
    max: PRICE_MAX,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  }));
  const fixedFee =
    meter.fixedFee === null
      ? []
      : [
          {
            name: 'Fixed fee (€/year)',
            external_id: ids.feature(FIXED_FEE_FEATURE),
            category: DEVICE_FEATURE_CATEGORIES.CURRENCY,
            type: DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL,
            unit: DEVICE_FEATURE_UNITS.EURO,
            min: 0,
            max: FIXED_FEE_MAX,
            read_only: true,
            has_feedback: false,
            keep_history: true,
          },
        ];
  return {
    name: `Luminus ${KIND_NAMES[meter.kind]} ${meter.ean}`,
    external_id: ids.device,
    // Polled every minute: a dynamic price changes on the hour, the poll
    // publishes only what changed (see src/service.js).
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    params: [
      { name: 'ean', value: meter.ean },
      { name: 'product', value: meter.productName },
      { name: 'contract', value: meter.dynamic ? 'dynamic' : 'fixed-variable' },
    ],
    features: [...priceFeatures, ...fixedFee],
  };
}

/**
 * States of one meter at an instant: the price of every rate (the hourly one
 * on a dynamic contract, when the market hour is known) and the fixed fee.
 * @param {(rate: object) => number | null} currentPrice price of a rate now
 */
export function meterStates(gladys, meter, currentPrice) {
  const ids = meterIds(gladys, meter.ean);
  const states = [];
  for (const rate of meter.rates) {
    const price = currentPrice(rate);
    if (Number.isFinite(price)) {
      states.push({ device_feature_external_id: ids.feature(rate.featureKey), state: price });
    }
  }
  if (Number.isFinite(meter.fixedFee)) {
    states.push({
      device_feature_external_id: ids.feature(FIXED_FEE_FEATURE),
      state: meter.fixedFee,
    });
  }
  return states;
}
