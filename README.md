# Luminus

The prices of the Belgian energy supplier [Luminus](https://www.luminus.be) in [Gladys Assistant](https://gladysassistant.com): hourly prices of a dynamic contract, rates of fixed and variable contracts (electricity and gas), read from the My Luminus customer area.

_Les prix Luminus dans Gladys : contrat dynamique heure par heure, contrats fixes et variables._

Inspired by the Home Assistant integration [My Luminus - Pricing](https://github.com/VinzzB/my-luminus-pricing-ha-addon). Hourly market prices: [Energy-Charts](https://energy-charts.info) (Fraunhofer ISE, EPEX SPOT data, CC BY 4.0).

An external integration for Gladys, built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Unofficial: Luminus publishes no API, and this project is not affiliated with Luminus. Follow the progress in the [issues](https://github.com/prohand/gladys-luminus/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Luminus** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-luminus · Open in a codespace: https://codespaces.new/prohand/gladys-luminus

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-luminus:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
