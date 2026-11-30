// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, SDK v0.14+, Gladys 5.1+).
//
// `luminus_prices` shows the essentials of one meter (setting `device`, the
// first dynamic meter — else the first meter — when left empty):
//   - dynamic contract: the live price of the hour, the next hour, today's
//     min and max, the hourly price chart of today and tomorrow, the level of
//     the hour and the cheapest hour;
//   - fixed/variable contract: the live tile of every rate and of the fixed
//     fee, the product and the meter layout.
// A "Refresh" button reads My Luminus again.
//
// Live tiles reference the device features, the rest is computed from what
// the service holds. Texts are multi-language objects picked by the core.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FIXED_FEE_FEATURE, meterIds } from './devices/meter.js';
import { PRICE_LEVELS, mainRate, summarize } from './pricing.js';
import { HOUR_MS, brusselsDate, brusselsParts, hourStart, nextBrusselsDate } from './time.js';

const logger = createLogger({ name: 'widgets' });

export const PRICES_WIDGET = 'luminus_prices';
export const WIDGET_ACTIONS = { REFRESH: 'refresh' };

const t = (en, fr, de, es) => ({ en, fr, de, es });
const PRICE_UNIT = '€/kWh';
const MIN_TTL = 60;
const MAX_TTL = 3600;

const LEVELS = {
  [PRICE_LEVELS.NEGATIVE]: {
    value: t('Negative', 'Négatif', 'Negativ', 'Negativo'),
    color: WIDGET_COLORS.SUCCESS,
  },
  [PRICE_LEVELS.LOW]: { value: t('Low', 'Bas', 'Niedrig', 'Bajo'), color: WIDGET_COLORS.SUCCESS },
  [PRICE_LEVELS.NORMAL]: {
    value: t('Normal', 'Normal', 'Normal', 'Normal'),
    color: WIDGET_COLORS.NEUTRAL,
  },
  [PRICE_LEVELS.HIGH]: { value: t('High', 'Élevé', 'Hoch', 'Alto'), color: WIDGET_COLORS.DANGER },
};

// Tile labels of the rates (≤ 24 characters).
const RATE_LABELS = {
  single: t('Single rate', 'Tarif unique', 'Einheitstarif', 'Tarifa única'),
  dualDay: t('Day rate', 'Tarif jour', 'Tagtarif', 'Tarifa día'),
  dualNight: t('Night rate', 'Tarif nuit', 'Nachttarif', 'Tarifa noche'),
  exclusiveNight: t('Excl. night', 'Exclusif nuit', 'Exkl. Nacht', 'Excl. noche'),
  peak: t('Peak', 'Pointe', 'Spitze', 'Punta'),
  offPeak: t('Off-peak', 'Creuses', 'Nebenzeit', 'Valle'),
  superOffPeak: t('Super off-peak', 'Super creuses', 'Super-Nebenzeit', 'Supervalle'),
};
const INJECTION = t('Inj.', 'Inj.', 'Einsp.', 'Iny.');

function rateLabel(rate) {
  if (rate.injection) {
    const rest = rate.key.slice('injection'.length);
    const base = rest.charAt(0).toLowerCase() + rest.slice(1);
    const label = RATE_LABELS[base];
    if (label) {
      return Object.fromEntries(
        Object.entries(label).map(([lang, text]) => [lang, `${INJECTION[lang]} ${text}`]),
      );
    }
  }
  return RATE_LABELS[rate.key] ?? rate.name;
}

const round4 = (value) => Math.round(value * 10000) / 10000;

/** The meter the widget shows. */
function pickMeter(gladys, service, settings) {
  if (settings?.device) {
    const chosen = service.findMeter(gladys, settings.device);
    if (chosen) return chosen;
  }
  return service.dynamicMeters[0] ?? service.meters[0] ?? null;
}

const refreshButton = {
  type: 'button',
  label: t('Refresh', 'Actualiser', 'Aktualisieren', 'Actualizar'),
  icon: 'refresh-cw',
  style: 'secondary',
  action: { key: WIDGET_ACTIONS.REFRESH },
};

function emptyContent(service) {
  const text = service.lastError
    ? t(
        'My Luminus could not be read: check the configuration of the integration.',
        'My Luminus n’a pas pu être lu : vérifiez la configuration de l’intégration.',
        'My Luminus konnte nicht gelesen werden: Prüfen Sie die Konfiguration der Integration.',
        'No se pudo leer My Luminus: compruebe la configuración de la integración.',
      )
    : t(
        'No Luminus meter yet: enter your My Luminus account in the configuration.',
        'Aucun compteur Luminus : saisissez votre compte My Luminus dans la configuration.',
        'Noch kein Luminus-Zähler: Geben Sie Ihr My-Luminus-Konto in der Konfiguration ein.',
        'Aún no hay contador Luminus: introduzca su cuenta My Luminus en la configuración.',
      );
  return { ttl_seconds: 300, components: [{ type: 'text', text }, refreshButton] };
}

function dynamicContent(gladys, service, meter) {
  const ids = meterIds(gladys, meter.ean);
  const now = service.now();
  const today = brusselsDate(now);
  const tomorrow = nextBrusselsDate(now);
  const hours = service
    .hourlyPrices(meter)
    .filter((hour) => [today, tomorrow].includes(brusselsDate(hour.start)));
  const todaySummary = summarize(hours.filter((hour) => brusselsDate(hour.start) === today));
  const current = service.currentPrice(meter);
  const level = LEVELS[current.level];
  const hasTomorrow = hours.some((hour) => brusselsDate(hour.start) === tomorrow);
  const rate = mainRate(meter);

  const components = [
    {
      type: 'value',
      label: t('Now', 'Maintenant', 'Jetzt', 'Ahora'),
      icon: 'zap',
      device_feature: ids.feature(rate.featureKey),
      ...(level ? { color: level.color } : {}),
    },
    {
      type: 'value',
      label: t('Next hour', 'Heure suivante', 'Nächste Stunde', 'Próxima hora'),
      icon: 'clock',
      value: current.next_price === null ? '-' : round4(current.next_price),
      unit: PRICE_UNIT,
    },
  ];
  if (todaySummary) {
    components.push(
      {
        type: 'value',
        label: t('Today min', 'Min. du jour', 'Heute min.', 'Mín. de hoy'),
        icon: 'trending-down',
        value: round4(todaySummary.min),
        unit: PRICE_UNIT,
        color: WIDGET_COLORS.SUCCESS,
      },
      {
        type: 'value',
        label: t('Today max', 'Max. du jour', 'Heute max.', 'Máx. de hoy'),
        icon: 'trending-up',
        value: round4(todaySummary.max),
        unit: PRICE_UNIT,
        color: WIDGET_COLORS.DANGER,
      },
    );
  }
  if (hours.length > 0) {
    components.push({
      type: 'chart',
      chart_type: 'stepline',
      title: t('Hourly prices', 'Prix horaires', 'Stundenpreise', 'Precios por hora'),
      unit: PRICE_UNIT,
      now_marker: true,
      series: [
        {
          name: t('Price', 'Prix', 'Preis', 'Precio'),
          points: hours.map((hour) => ({
            t: new Date(hour.start).toISOString(),
            v: round4(hour.price),
          })),
        },
      ],
      ...(todaySummary
        ? {
            annotations: [
              {
                t: new Date(todaySummary.cheapest.start).toISOString(),
                value: round4(todaySummary.min),
                label: 'Min',
                color: WIDGET_COLORS.SUCCESS,
              },
              {
                t: new Date(todaySummary.dearest.start).toISOString(),
                value: round4(todaySummary.max),
                label: 'Max',
                color: WIDGET_COLORS.DANGER,
              },
            ],
          }
        : {}),
    });
  }
  const items = [
    {
      label: t('Product', 'Produit', 'Produkt', 'Producto'),
      icon: 'file-text',
      value: meter.productName || '-',
      color: WIDGET_COLORS.NEUTRAL,
    },
    {
      label: t('Current hour', 'Heure en cours', 'Aktuelle Stunde', 'Hora actual'),
      icon: 'activity',
      value: level?.value ?? t('Unknown', 'Inconnu', 'Unbekannt', 'Desconocido'),
      color: level?.color ?? WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (todaySummary) {
    items.push({
      label: t('Cheapest hour', 'Heure la moins chère', 'Günstigste Stunde', 'Hora más barata'),
      icon: 'sunrise',
      value: brusselsParts(todaySummary.cheapest.start).time,
      color: WIDGET_COLORS.SUCCESS,
    });
  }
  items.push({
    label: t('Tomorrow’s prices', 'Prix de demain', 'Preise für morgen', 'Precios de mañana'),
    icon: 'calendar',
    value: hasTomorrow
      ? t('Published', 'Publiés', 'Veröffentlicht', 'Publicados')
      : t('Around 13:00', 'Vers 13 h', 'Gegen 13 Uhr', 'Hacia las 13:00'),
    color: hasTomorrow ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
  });
  components.push({ type: 'status', items }, refreshButton);

  // Reload at the next hour, when the computed tiles change.
  const untilNextHour = Math.ceil((hourStart(now) + HOUR_MS - now) / 1000) + 5;
  return {
    ttl_seconds: Math.min(MAX_TTL, Math.max(MIN_TTL, untilNextHour)),
    components,
  };
}

function standardContent(gladys, service, meter) {
  const ids = meterIds(gladys, meter.ean);
  const tiles = meter.rates.slice(0, 5).map((rate) => ({
    type: 'value',
    label: rateLabel(rate),
    icon: rate.injection ? 'sun' : 'zap',
    device_feature: ids.feature(rate.featureKey),
  }));
  if (meter.fixedFee !== null) {
    tiles.push({
      type: 'value',
      label: t('Fixed fee', 'Redevance fixe', 'Grundgebühr', 'Cuota fija'),
      icon: 'calendar',
      device_feature: ids.feature(FIXED_FEE_FEATURE),
    });
  }
  const items = [
    {
      label: t('Product', 'Produit', 'Produkt', 'Producto'),
      icon: 'file-text',
      value: meter.productName || '-',
      color: WIDGET_COLORS.NEUTRAL,
    },
    {
      label: t('Energy', 'Énergie', 'Energie', 'Energía'),
      icon: meter.kind === 'gas' ? 'wind' : 'zap',
      value:
        meter.kind === 'gas'
          ? t('Gas', 'Gaz', 'Gas', 'Gas')
          : t('Electricity', 'Électricité', 'Strom', 'Electricidad'),
      color: WIDGET_COLORS.NEUTRAL,
    },
    {
      label: t('Meter', 'Compteur', 'Zähler', 'Contador'),
      icon: 'hash',
      value: meter.ean,
      color: WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (meter.wantsDynamic && !meter.dynamic) {
    items.push({
      label: t('Hourly prices', 'Prix horaires', 'Stundenpreise', 'Precios por hora'),
      icon: 'alert-triangle',
      value: t('No formula', 'Pas de formule', 'Keine Formel', 'Sin fórmula'),
      color: WIDGET_COLORS.WARNING,
    });
  }
  return {
    // Live tiles follow the states; the rest moves with the contracts only.
    ttl_seconds: MAX_TTL,
    components: [...tiles, { type: 'status', items }, refreshButton],
  };
}

export const WIDGETS = {
  [PRICES_WIDGET]: {
    async get(gladys, { settings, service }) {
      logger.debug(`onWidgetGet <- ${PRICES_WIDGET}`);
      const meter = pickMeter(gladys, service, settings);
      if (!meter) {
        return emptyContent(service);
      }
      return meter.dynamic
        ? dynamicContent(gladys, service, meter)
        : standardContent(gladys, service, meter);
    },

    async action(gladys, { actionKey, service }) {
      logger.info(`onWidgetAction <- ${PRICES_WIDGET}.${actionKey}`);
      if (actionKey !== WIDGET_ACTIONS.REFRESH) {
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      await service.sync(gladys, { force: true });
      await service.publishAll(gladys);
      return t(
        `Prices refreshed (${service.meters.length} meter(s)).`,
        `Prix actualisés (${service.meters.length} compteur(s)).`,
        `Preise aktualisiert (${service.meters.length} Zähler).`,
        `Precios actualizados (${service.meters.length} contador(es)).`,
      );
    },
  },
};

/** Ask the core to re-pull every widget now (after a refresh, a new config). */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
