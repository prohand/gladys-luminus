// -----------------------------------------------------------------------------
// Device registry.
//
// Luminus has one device type: the meter (one per EAN of the account, see
// meter.js). The list follows the account: it is rebuilt from the meters the
// service read on My Luminus.
// -----------------------------------------------------------------------------

import { buildMeterDevice, meterExternalId } from './meter.js';

/** Discovery payload: one device per known meter. */
export function buildDiscoveredDevices(gladys, meters) {
  return meters.map((meter) => buildMeterDevice(gladys, meter));
}

/** The meter behind a device external_id, or undefined. */
export function findMeterByExternalId(gladys, meters, externalId) {
  return meters.find((meter) => meterExternalId(gladys, meter.ean) === externalId);
}
