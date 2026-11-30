// -----------------------------------------------------------------------------
// Configuration screen actions (manifest `actions`).
//
// `test_connection` logs in to My Luminus with the saved credentials, reads
// the meters and their contracts, and says what it found under the button.
// The resolved message is a multi-language object; throwing shows the error.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { LuminusAuthError } from './luminus.js';

const logger = createLogger({ name: 'actions' });

export const ACTIONS = {
  async test_connection(gladys, { service }) {
    logger.info('Action test_connection');
    try {
      await service.sync(gladys, { force: true });
    } catch (err) {
      if (err instanceof LuminusAuthError) {
        return {
          en: 'Login refused: check the e-mail address and the password, then save.',
          fr: 'Connexion refusée : vérifiez l’adresse e-mail et le mot de passe, puis enregistrez.',
          de: 'Anmeldung abgelehnt: Prüfen Sie E-Mail-Adresse und Passwort und speichern Sie.',
          es: 'Acceso rechazado: compruebe el correo y la contraseña, y guarde.',
        };
      }
      return {
        en: `My Luminus cannot be reached: ${err.message}`,
        fr: `My Luminus est injoignable : ${err.message}`,
        de: `My Luminus ist nicht erreichbar: ${err.message}`,
        es: `My Luminus no está disponible: ${err.message}`,
      };
    }
    await service.publishAll(gladys);
    const count = service.meters.length;
    const dynamic = service.dynamicMeters.length;
    const products = [...new Set(service.meters.map((meter) => meter.productName))]
      .filter(Boolean)
      .join(', ');
    return {
      en: `Connected: ${count} meter(s), ${dynamic} on a dynamic contract. ${products}`.trim(),
      fr: `Connecté : ${count} compteur(s), dont ${dynamic} en contrat dynamique. ${products}`.trim(),
      de: `Verbunden: ${count} Zähler, davon ${dynamic} mit dynamischem Vertrag. ${products}`.trim(),
      es: `Conectado: ${count} contador(es), ${dynamic} con contrato dinámico. ${products}`.trim(),
    };
  },
};
