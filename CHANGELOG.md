# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the Luminus integration, created from the Gladys JavaScript template.
- My Luminus account: login with the e-mail address and the password of the customer area, one device per meter (EAN) with the prices of its contract in €/kWh VAT included and the annual fixed fee.
- Fixed and variable contracts: the rates of the month (single, day, night, exclusive night, SmartFlex peak / off-peak / super off-peak, injection).
- Dynamic contract: hourly prices from the contract formula applied to the Belgian day-ahead price (Belpex), detected from the product name or forced in the configuration, with an optional formula override.
- Scene triggers: new hourly price (filter by level), tomorrow's prices published, contract prices changed.
- Scene actions: refresh the prices, get the current price, find the cheapest consecutive hours.
- Dashboard widget "Luminus prices": live price, hourly chart of today and tomorrow, or the rates of a fixed/variable contract.
- "Test the connection" action in the configuration screen.
- Catalog descriptions and every text in English, French, German and Spanish; the integration is declared for Belgium (`countries: ["BE"]`, Gladys 5.3.0 or later) and cloud only.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version, 0.16.1 (already the template's).

### Removed

- The demo devices, the Open-Meteo weather example and their tests, manifest entries and documentation.

[Unreleased]: https://github.com/prohand/gladys-luminus/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-luminus/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-luminus/releases/tag/v1.1.0
