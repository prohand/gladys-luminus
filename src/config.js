// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys, from the `config_schema` of
// `gladys-assistant-integration.json`. The SDK fetches it (`gladys.getConfig()`)
// and notifies every change (`gladys.onConfigUpdated()`); this module only
// provides the defaults and normalizes the received object.
// -----------------------------------------------------------------------------

import { CONTRACT_MODES } from './pricing.js';

// Defaults: they MUST match the `default` values of the manifest
// `config_schema` (checked by test/manifest.test.js).
export const DEFAULT_CONFIG = {
  // My Luminus credentials (no default in the manifest).
  email: '',
  password: '',
  // How the electricity contract is priced: `auto` detects a dynamic product
  // from its name, `dynamic` / `standard` force it.
  electricity_contract: CONTRACT_MODES.AUTO,
  // Optional formula replacing the one My Luminus gives for a dynamic
  // contract, e.g. "0.00102 x Belpex + 0.0145" (€/kWh, VAT excluded).
  dynamic_formula: '',
  // Hours between two reads of the contracts on My Luminus. The rates of a
  // fixed or variable contract change at most once a month.
  refresh_hours: 6,
};

const MIN_REFRESH_HOURS = 1;
const MAX_REFRESH_HOURS = 24;

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const refreshHours = Number(raw.refresh_hours ?? DEFAULT_CONFIG.refresh_hours);
  const mode = Object.values(CONTRACT_MODES).includes(raw.electricity_contract)
    ? raw.electricity_contract
    : DEFAULT_CONFIG.electricity_contract;
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    email: String(raw.email ?? '').trim(),
    password: String(raw.password ?? ''),
    electricity_contract: mode,
    dynamic_formula: String(raw.dynamic_formula ?? '').trim(),
    // Values may arrive as strings from a form; keep them in range.
    refresh_hours: Number.isFinite(refreshHours)
      ? Math.min(MAX_REFRESH_HOURS, Math.max(MIN_REFRESH_HOURS, refreshHours))
      : DEFAULT_CONFIG.refresh_hours,
  };
}

/** True once the credentials are filled in. */
export function hasCredentials(config) {
  return config.email !== '' && config.password !== '';
}
