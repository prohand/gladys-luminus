// -----------------------------------------------------------------------------
// Luminus service: what the integration knows, and when it reads it again.
//
// - The CONTRACTS (meters, products, rates) are read on My Luminus every
//   `refresh_hours` (a fixed or variable rate changes at most once a month).
// - The MARKET (Belgian day-ahead hourly prices) is read only when a meter is
//   on a dynamic contract: once for today, then again from 13:00 until the
//   next day's prices are published.
// - Every poll (once a minute per meter) publishes the prices of that meter
//   at the current hour; only the values that changed reach Gladys.
//
// The scene triggers are fired here, on the transitions the service observes
// — never on the first read after a start, so a restart does not repeat
// them:
//   - `price_hour_started`        a new hour began on a dynamic contract;
//   - `tomorrow_prices_published` the next day's hourly prices are known;
//   - `contract_prices_changed`   the rates of a fixed/variable contract moved.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { LuminusAuthError, LuminusClient } from './luminus.js';
import { fetchDayAheadPrices } from './market.js';
import {
  hourlyPrices,
  mainRate,
  normalizeMeter,
  priceLevel,
  summarize,
  dynamicPrice,
} from './pricing.js';
import { hasCredentials, normalizeConfig } from './config.js';
import { buildDiscoveredDevices, findMeterByExternalId } from './devices/index.js';
import { meterExternalId, meterStates } from './devices/meter.js';
import { HOUR_MS, brusselsDate, brusselsParts, hourStart, nextBrusselsDate } from './time.js';

const logger = createLogger({ name: 'service' });

export const SCENE_TRIGGERS = {
  PRICE_HOUR_STARTED: 'price_hour_started',
  TOMORROW_PRICES_PUBLISHED: 'tomorrow_prices_published',
  CONTRACT_PRICES_CHANGED: 'contract_prices_changed',
};

// Wait between two attempts after a failure, and between two reads of the
// market while the next day's prices are awaited.
export const RETRY_MS = 15 * 60 * 1000;
// The day-ahead auction results are published around 12:45-13:00.
const TOMORROW_PRICES_HOUR = 13;
// An unchanged price is re-sent every 30 minutes, so it stays recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;

const NOT_CONFIGURED = {
  en: 'Enter your My Luminus e-mail address and password.',
  fr: 'Saisissez l’adresse e-mail et le mot de passe de votre compte My Luminus.',
  de: 'Geben Sie die E-Mail-Adresse und das Passwort Ihres My-Luminus-Kontos ein.',
  es: 'Introduzca el correo electrónico y la contraseña de su cuenta My Luminus.',
};
const LOGIN_REFUSED = {
  en: 'My Luminus refused the login: check the e-mail address and the password.',
  fr: 'My Luminus a refusé la connexion : vérifiez l’adresse e-mail et le mot de passe.',
  de: 'My Luminus hat die Anmeldung abgelehnt: Prüfen Sie E-Mail-Adresse und Passwort.',
  es: 'My Luminus rechazó el acceso: compruebe el correo electrónico y la contraseña.',
};
const UNREACHABLE = {
  en: 'My Luminus cannot be reached right now, new attempt in 15 minutes.',
  fr: 'My Luminus est injoignable pour le moment, nouvel essai dans 15 minutes.',
  de: 'My Luminus ist gerade nicht erreichbar, neuer Versuch in 15 Minuten.',
  es: 'My Luminus no está disponible ahora, nuevo intento en 15 minutos.',
};

const defaultCreateClient = (config) =>
  new LuminusClient({ email: config.email, password: config.password });

export class LuminusService {
  /**
   * @param {object} [options]
   * @param {(config: object) => { getMeters: Function, getPriceInformation: Function }} [options.createClient]
   * @param {(range: { from: string, to: string }) => Promise<{ start: number, price: number }[]>} [options.fetchMarket]
   * @param {() => number} [options.now]
   */
  constructor({
    createClient = defaultCreateClient,
    fetchMarket = fetchDayAheadPrices,
    now = () => Date.now(),
  } = {}) {
    this.createClient = createClient;
    this.fetchMarket = fetchMarket;
    this.now = now;
    this.config = normalizeConfig();
    this.client = null;
    // Raw My Luminus answers, kept to re-price without network when the
    // contract settings change.
    this.sources = [];
    this.meters = [];
    this.contracts = { fetchedAt: null, attemptAt: null };
    this.market = { hours: [], fetchedAt: null, attemptAt: null };
    this.lastSlots = new Map(); // ean -> start of the last hour published
    this.publishedDevices = null;
    this.connection = null; // last status sent to Gladys
    this.lastError = null;
    this.inflight = null;
  }

  /** Apply a (new) configuration. */
  setConfig(rawConfig) {
    const config = normalizeConfig(rawConfig);
    const credentialsChanged =
      config.email !== this.config.email || config.password !== this.config.password;
    this.config = config;
    if (credentialsChanged || !this.client) {
      this.client = hasCredentials(config) ? this.createClient(config) : null;
      this.contracts = { fetchedAt: null, attemptAt: null };
      if (credentialsChanged) {
        this.sources = [];
      }
    }
    this.meters = this.sources.map(({ source, info }) => normalizeMeter(source, info, config));
  }

  get dynamicMeters() {
    return this.meters.filter((meter) => meter.dynamic);
  }

  findMeter(gladys, externalId) {
    return findMeterByExternalId(gladys, this.meters, externalId);
  }

  /**
   * Read what is due (contracts, market), publish the device list when it
   * changed, fire the scene triggers of what moved. Concurrent calls share
   * the same run. `force` reads everything now and rethrows a failure (for
   * the user-triggered refreshes); otherwise a failure is logged, reported
   * in the connection status and retried 15 minutes later.
   */
  sync(gladys, { force = false } = {}) {
    if (!this.inflight) {
      this.inflight = this.runSync(gladys, force).finally(() => {
        this.inflight = null;
      });
      return this.inflight;
    }
    if (!force) {
      return this.inflight;
    }
    // A forced refresh arriving during a routine one runs right after it.
    return this.inflight.catch(() => {}).then(() => this.sync(gladys, { force }));
  }

  async runSync(gladys, force) {
    if (!this.client) {
      await this.reportConnection(gladys, false, NOT_CONFIGURED);
      if (force) {
        throw new LuminusAuthError('E-mail address and password are required');
      }
      return;
    }
    try {
      if (force || this.contractsDue()) {
        await this.refreshContracts(gladys);
      }
      if (this.dynamicMeters.length > 0 && (force || this.marketDue())) {
        await this.refreshMarket(gladys);
      }
      await this.publishDevices(gladys);
      this.lastError = null;
      await this.reportConnection(gladys, true);
    } catch (err) {
      this.lastError = err;
      logger.warn(`Refresh failed: ${err.message}`);
      await this.reportConnection(
        gladys,
        false,
        err instanceof LuminusAuthError ? LOGIN_REFUSED : UNREACHABLE,
      );
      if (force) {
        throw err;
      }
    }
  }

  contractsDue() {
    const now = this.now();
    const { fetchedAt, attemptAt } = this.contracts;
    if (attemptAt !== null && now - attemptAt < RETRY_MS) {
      return false;
    }
    return fetchedAt === null || now - fetchedAt >= this.config.refresh_hours * HOUR_MS;
  }

  marketDue() {
    const now = this.now();
    const { hours, attemptAt } = this.market;
    if (attemptAt !== null && now - attemptAt < RETRY_MS) {
      return false;
    }
    const current = hourStart(now);
    if (!hours.some((hour) => hour.start === current)) {
      return true;
    }
    const tomorrow = nextBrusselsDate(now);
    return (
      brusselsParts(now).hour >= TOMORROW_PRICES_HOUR &&
      !hours.some((hour) => brusselsDate(hour.start) === tomorrow)
    );
  }

  async refreshContracts(gladys) {
    this.contracts.attemptAt = this.now();
    const sources = [];
    for (const source of await this.client.getMeters()) {
      try {
        sources.push({ source, info: await this.client.getPriceInformation(source.ean) });
      } catch (err) {
        if (err instanceof LuminusAuthError) throw err;
        // One meter without price information does not hide the others.
        logger.warn(`No price information for one meter: ${err.message}`);
      }
    }
    const previous = new Map(this.meters.map((meter) => [meter.ean, meter]));
    const firstRead = this.contracts.fetchedAt === null;
    this.sources = sources;
    this.meters = sources.map(({ source, info }) => normalizeMeter(source, info, this.config));
    this.contracts.fetchedAt = this.now();
    logger.info(`${this.meters.length} Luminus meter(s) read`);

    if (firstRead) return;
    for (const meter of this.meters) {
      const before = previous.get(meter.ean);
      if (!before || meter.dynamic || !ratesChanged(before, meter)) continue;
      const rate = mainRate(meter);
      const old = before.rates.find((entry) => entry.key === rate?.key);
      await this.fireEvent(gladys, SCENE_TRIGGERS.CONTRACT_PRICES_CHANGED, {
        device: meterExternalId(gladys, meter.ean),
        product: meter.productName,
        price: rate?.price ?? null,
        previous_price: old?.price ?? null,
      });
    }
  }

  async refreshMarket(gladys) {
    const now = this.now();
    this.market.attemptAt = now;
    const tomorrow = nextBrusselsDate(now);
    const hadTomorrow = this.market.hours.some((hour) => brusselsDate(hour.start) === tomorrow);
    const firstRead = this.market.fetchedAt === null;
    const hours = await this.fetchMarket({ from: brusselsDate(now), to: tomorrow });
    this.market = { hours, fetchedAt: now, attemptAt: now };
    logger.info(`${hours.length} hourly market prices read`);

    const hasTomorrow = hours.some((hour) => brusselsDate(hour.start) === tomorrow);
    if (firstRead || hadTomorrow || !hasTomorrow) return;
    for (const meter of this.dynamicMeters) {
      const summary = summarize(
        this.hourlyPrices(meter).filter((hour) => brusselsDate(hour.start) === tomorrow),
      );
      if (!summary) continue;
      await this.fireEvent(gladys, SCENE_TRIGGERS.TOMORROW_PRICES_PUBLISHED, {
        device: meterExternalId(gladys, meter.ean),
        min_price: summary.min,
        max_price: summary.max,
        average_price: summary.average,
        cheapest_hour: brusselsParts(summary.cheapest.start).time,
      });
    }
  }

  /** Publish the device list when it differs from the last one published. */
  async publishDevices(gladys) {
    const devices = buildDiscoveredDevices(gladys, this.meters);
    const signature = JSON.stringify(devices);
    if (signature === this.publishedDevices) return;
    await gladys.publishDiscoveredDevices(devices);
    this.publishedDevices = signature;
  }

  /** Forget the device list published, so the next sync publishes it again. */
  resetPublication() {
    this.publishedDevices = null;
  }

  /** Hourly prices of the main rate of a dynamic meter (today and tomorrow). */
  hourlyPrices(meter) {
    return meter.dynamic ? hourlyPrices(mainRate(meter), this.market.hours) : [];
  }

  /** Price of one rate at an instant (null on a dynamic hour not known yet). */
  priceAt(meter, rate, at = this.now()) {
    if (!meter.dynamic) {
      return rate.price;
    }
    if (!rate.formula) {
      return null;
    }
    const hour = this.market.hours.find((entry) => entry.start === hourStart(at));
    return hour ? dynamicPrice(rate.formula, hour.price) : null;
  }

  /**
   * What a scene, a widget or a trigger needs to know about a meter now:
   * the price of its main rate, its level and the next hour's price.
   */
  currentPrice(meter) {
    const rate = mainRate(meter);
    if (!rate) {
      return { price: null, level: null, next_price: null, valid_until: null };
    }
    const now = this.now();
    if (!meter.dynamic) {
      return { price: rate.price, level: null, next_price: null, valid_until: null };
    }
    const hours = this.hourlyPrices(meter);
    const start = hourStart(now);
    const current = hours.find((hour) => hour.start === start);
    const next = hours.find((hour) => hour.start === start + HOUR_MS);
    return {
      price: current?.price ?? null,
      level: current ? priceLevel(hours, start) : null,
      next_price: next?.price ?? null,
      valid_until: new Date(start + HOUR_MS).toISOString(),
    };
  }

  /** Publish the states of one meter, and fire the new-hour trigger. */
  async publishMeter(gladys, meter) {
    const states = meterStates(gladys, meter, (rate) => this.priceAt(meter, rate));
    if (states.length > 0) {
      await gladys.publishChangedStates(states, { heartbeat: STATE_HEARTBEAT_MS });
    }
    if (!meter.dynamic) return;
    const { price, level, next_price: nextPrice } = this.currentPrice(meter);
    if (price === null) return;
    const slot = hourStart(this.now());
    const last = this.lastSlots.get(meter.ean);
    this.lastSlots.set(meter.ean, slot);
    if (last === undefined || last === slot) return;
    await this.fireEvent(gladys, SCENE_TRIGGERS.PRICE_HOUR_STARTED, {
      device: meterExternalId(gladys, meter.ean),
      level,
      price,
      next_price: nextPrice,
    });
  }

  async publishAll(gladys) {
    for (const meter of this.meters) {
      await this.publishMeter(gladys, meter);
    }
  }

  /** Handler of `onPoll`: refresh what is due, then publish this meter. */
  async poll(gladys, device) {
    await this.sync(gladys);
    const meter = this.findMeter(gladys, device.external_id);
    if (!meter) {
      return false;
    }
    await this.publishMeter(gladys, meter);
    return true;
  }

  async fireEvent(gladys, key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      // A trigger lost is not worth failing the refresh that observed it.
      logger.warn(`Scene event ${key} not sent: ${err.message}`);
    }
  }

  async reportConnection(gladys, connected, message) {
    const status = connected ? 'ok' : JSON.stringify(message);
    if (status === this.connection) return;
    try {
      await gladys.setConnectionStatus(connected, message);
      this.connection = status;
    } catch (err) {
      logger.warn(`Connection status not sent: ${err.message}`);
    }
  }

  /** Forget the connection status sent, so it is sent again (reconnection). */
  resetConnectionStatus() {
    this.connection = null;
  }
}

function ratesChanged(before, after) {
  const prices = (meter) =>
    JSON.stringify([meter.fixedFee, ...meter.rates.map((rate) => [rate.key, rate.price])]);
  return prices(before) !== prices(after);
}
