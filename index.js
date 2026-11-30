// -----------------------------------------------------------------------------
// Entry point of the Luminus integration for Gladys.
//
// SDK wiring only: every handler is registered BEFORE connect(), the work
// lives in src/ (service.js reads My Luminus and the market, devices/ builds
// the meters, scenes.js / widgets.js / actions.js answer Gladys).
//
// The Gladys supervisor provides GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN
// and GLADYS_INTEGRATION_SELECTOR: `new GladysIntegration()` reads them.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { LuminusService } from './src/service.js';
import { ACTIONS } from './src/actions.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';

const gladys = new GladysIntegration();
const service = new LuminusService();

// --- Discovery: Gladys asks for the list of devices --------------------------
gladys.onScanRequest(async () => {
  service.resetPublication();
  await service.sync(gladys);
  await service.publishDevices(gladys);
});

// --- Polling: once a minute per meter ----------------------------------------
// The service reads My Luminus / the market only when due, and publishes only
// the prices that changed.
gladys.onPoll(async (device) => {
  await service.poll(gladys, device);
});

// A meter just added by the user: publish its prices right away instead of
// waiting for the next poll.
gladys.onDeviceCreated(async (device) => {
  const meter = service.findMeter(gladys, device.external_id);
  if (meter) {
    await service.publishMeter(gladys, meter);
  }
});

// --- Configuration screen actions --------------------------------------------
for (const [key, handler] of Object.entries(ACTIONS)) {
  gladys.onAction(key, (fields) => handler(gladys, { fields, service }));
}

// --- Scene actions -----------------------------------------------------------
// The scene TRIGGERS need no handler: the service fires them with
// publishSceneEvent (see src/service.js).
for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(key, (fields) => handler(gladys, { fields, service }));
}

// --- Dashboard widgets -------------------------------------------------------
for (const [key, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(key, (request) => widget.get(gladys, { ...request, service }));
  gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
    widget.action(gladys, { actionKey, params, settings, service }),
  );
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  logger.info('Configuration updated');
  service.setConfig(newConfig);
  await service.sync(gladys);
  await service.publishAll(gladys);
  refreshWidgets(gladys);
});

// --- Connection lifecycle ----------------------------------------------------
gladys.on('connected', async () => {
  try {
    service.setConfig(await gladys.getConfig());
    // Gladys may have restarted: send the device list and the status again.
    service.resetPublication();
    service.resetConnectionStatus();
    await service.sync(gladys);
    await service.publishAll(gladys);
    refreshWidgets(gladys);
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
    await gladys
      .setConnectionStatus(false, {
        en: 'Initialization failed, check the integration logs.',
        fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
        de: 'Die Initialisierung ist fehlgeschlagen, prüfen Sie die Logs der Integration.',
        es: 'La inicialización falló, revise los registros de la integración.',
      })
      .catch(() => {});
  }
});

// --- Graceful shutdown -------------------------------------------------------
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
});

// --- Startup -----------------------------------------------------------------
logger.info('Starting the Luminus integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
