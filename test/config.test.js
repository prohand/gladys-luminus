import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, hasCredentials, normalizeConfig } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps the user values and trims the e-mail address', () => {
  const config = normalizeConfig({
    email: ' me@example.com ',
    password: ' pass ',
    electricity_contract: 'dynamic',
  });
  assert.equal(config.email, 'me@example.com');
  assert.equal(config.password, ' pass ', 'a password is never altered');
  assert.equal(config.electricity_contract, 'dynamic');
});

test('normalizeConfig coerces and bounds the refresh interval', () => {
  assert.equal(normalizeConfig({ refresh_hours: '12' }).refresh_hours, 12);
  assert.equal(normalizeConfig({ refresh_hours: 0 }).refresh_hours, 1);
  assert.equal(normalizeConfig({ refresh_hours: 100 }).refresh_hours, 24);
  assert.equal(normalizeConfig({ refresh_hours: 'abc' }).refresh_hours, 6);
});

test('an unknown contract mode falls back to automatic', () => {
  assert.equal(normalizeConfig({ electricity_contract: 'weird' }).electricity_contract, 'auto');
});

test('hasCredentials needs both the e-mail address and the password', () => {
  assert.equal(hasCredentials(normalizeConfig()), false);
  assert.equal(hasCredentials(normalizeConfig({ email: 'a@b.be' })), false);
  assert.equal(hasCredentials(normalizeConfig({ email: 'a@b.be', password: 'x' })), true);
});
