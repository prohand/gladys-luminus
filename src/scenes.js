// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, SDK v0.14+, Gladys 5.1+).
//
// - `refresh_prices`      read My Luminus (and the market) again now;
// - `get_current_price`   the price of a meter now, its level, the next hour;
// - `find_cheapest_hours` the cheapest block of N consecutive hours ahead on
//   a dynamic contract — "start the dishwasher at 03:00".
//
// `fields` arrive resolved and validated by the core; a `"source": "devices"`
// field is the external_id of the chosen meter. Each handler resolves the
// declared `outputs` (scalars). A scene action is never a condition: a meter
// without hourly prices answers `found: false` instead of failing.
//
// The scene TRIGGERS are fired by the service (src/service.js), never as a
// consequence of these actions.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { cheapestWindow } from './pricing.js';
import { brusselsParts } from './time.js';

const logger = createLogger({ name: 'scenes' });

const MIN_DURATION = 1;
const MAX_DURATION = 12;

function requireMeter(gladys, service, externalId) {
  const meter = service.findMeter(gladys, externalId);
  if (!meter) {
    throw new Error('Unknown Luminus meter');
  }
  return meter;
}

export const SCENE_ACTIONS = {
  async refresh_prices(gladys, { service }) {
    logger.info('Scene action refresh_prices');
    await service.sync(gladys, { force: true });
    await service.publishAll(gladys);
    return {
      meters: service.meters.length,
      dynamic_meters: service.dynamicMeters.length,
    };
  },

  async get_current_price(gladys, { fields, service }) {
    // Sync first: a refresh replaces the meter objects.
    await service.sync(gladys);
    const meter = requireMeter(gladys, service, fields.device);
    const current = service.currentPrice(meter);
    // Outputs stay typed: an unknown value is 0 / '' and `available` says so.
    return {
      available: current.price !== null,
      price: current.price ?? 0,
      level: current.level ?? '',
      next_price: current.next_price ?? 0,
      dynamic: meter.dynamic,
    };
  },

  async find_cheapest_hours(gladys, { fields, service }) {
    // Sync first: a refresh replaces the meter objects.
    await service.sync(gladys);
    const meter = requireMeter(gladys, service, fields.device);
    const duration = Math.min(
      MAX_DURATION,
      Math.max(MIN_DURATION, Math.round(Number(fields.duration) || MIN_DURATION)),
    );
    const window = cheapestWindow(service.hourlyPrices(meter), duration, service.now());
    if (!window) {
      return { found: false, start_time: '', end_time: '', start_date: '', average_price: 0 };
    }
    return {
      found: true,
      start_time: brusselsParts(window.start).time,
      end_time: brusselsParts(window.end).time,
      start_date: new Date(window.start).toISOString(),
      average_price: window.average,
    };
  },
};
