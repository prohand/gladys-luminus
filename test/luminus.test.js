import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CookieJar,
  LOGIN_BASE,
  LuminusAuthError,
  LuminusClient,
  LuminusError,
  METERS_PATH,
  PRICE_PATH,
  WEB_BASE,
} from '../src/luminus.js';
import { EAN_ELECTRICITY, METERS, PRICE_INFORMATION } from './fixtures.js';

const STATE = 'abc123';
const EMAIL = 'user@example.com';
const PASSWORD = 'correct horse';

function reply(status, { location, cookies = [], json, text = '' } = {}) {
  const headers = new Headers();
  if (location) headers.set('location', location);
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  const body = json === undefined ? text : JSON.stringify(json);
  return new Response(status === 204 || status === 304 ? null : body, { status, headers });
}

/**
 * A fake My Luminus: the Auth0 two-step login, then the API behind the
 * `appSession` cookie. `options.expireAfter` makes the session expire after
 * that many API calls.
 */
function fakeLuminus({ password = PASSWORD, expireAfter = Infinity } = {}) {
  const log = [];
  let sessions = 0;
  let apiCalls = 0;
  const fetch = async (url, init = {}) => {
    const { origin, pathname, searchParams } = new URL(url);
    const method = init.method ?? 'GET';
    const cookie = init.headers?.Cookie ?? '';
    const form = new URLSearchParams(init.body ?? '');
    log.push({ method, url, cookie, form, redirect: init.redirect });

    if (origin === WEB_BASE && pathname === '/myluminus/nl') {
      if (cookie.includes('appSession=')) return reply(200, { text: '<html>home</html>' });
      return reply(307, { location: '/myluminus/auth/login?returnTo=%2Fmyluminus%2Fnl' });
    }
    if (origin === WEB_BASE && pathname === '/myluminus/auth/login') {
      return reply(302, {
        location: `${LOGIN_BASE}/authorize?client_id=x`,
        cookies: ['auth_verification=v1; Path=/myluminus; HttpOnly; Secure'],
      });
    }
    if (origin === LOGIN_BASE && pathname === '/authorize') {
      return reply(302, {
        location: `/u/login/identifier?state=${STATE}`,
        cookies: ['auth0=a0; Path=/; HttpOnly; Secure'],
      });
    }
    if (origin === LOGIN_BASE && pathname === '/u/login/identifier') {
      if (method === 'GET') return reply(200, { text: '<form>e-mail</form>' });
      assert.equal(searchParams.get('state'), STATE);
      assert.ok(cookie.includes('auth0=a0'), 'the Auth0 cookie follows the login');
      if (form.get('username') !== EMAIL) return reply(400, { text: 'unknown user' });
      return reply(302, { location: `/u/login/password?state=${STATE}` });
    }
    if (origin === LOGIN_BASE && pathname === '/u/login/password') {
      if (method === 'GET') return reply(200, { text: '<form>password</form>' });
      if (form.get('password') !== password) return reply(400, { text: 'wrong password' });
      return reply(302, { location: `/authorize/resume?state=${STATE}` });
    }
    if (origin === LOGIN_BASE && pathname === '/authorize/resume') {
      return reply(302, { location: `${WEB_BASE}/myluminus/auth/callback?code=c0de` });
    }
    if (origin === WEB_BASE && pathname === '/myluminus/auth/callback') {
      assert.ok(cookie.includes('auth_verification=v1'), 'the verification cookie comes back');
      sessions += 1;
      return reply(302, {
        location: '/myluminus/nl',
        cookies: [
          `appSession=s${sessions}; Path=/; HttpOnly; Secure`,
          'auth_verification=; Max-Age=0; Path=/myluminus',
        ],
      });
    }
    if (origin === WEB_BASE && pathname.startsWith('/myluminus/api/')) {
      apiCalls += 1;
      if (!cookie.includes(`appSession=s${sessions}`) || sessions === 0) {
        return reply(401, { json: { error: 'unauthorized' } });
      }
      if (apiCalls > expireAfter) {
        expireAfter = Infinity;
        sessions += 1; // the server forgot the old session
        return reply(401, { json: { error: 'expired' } });
      }
      if (pathname === METERS_PATH) return reply(200, { json: METERS });
      if (pathname.startsWith(PRICE_PATH)) {
        const ean = decodeURIComponent(pathname.slice(PRICE_PATH.length));
        return reply(200, { json: PRICE_INFORMATION[ean] });
      }
      return reply(500, { text: 'oops' });
    }
    return reply(404, { text: 'not found' });
  };
  return { fetch, log, sessions: () => sessions };
}

test('the client logs in through Auth0 and reads the meters', async () => {
  const luminus = fakeLuminus();
  const client = new LuminusClient({ email: EMAIL, password: PASSWORD, fetch: luminus.fetch });
  const meters = await client.getMeters();
  assert.deepEqual(
    meters.map((meter) => meter.ean),
    METERS.meters.map((meter) => meter.ean),
  );
  assert.equal(luminus.sessions(), 1);
  assert.ok(
    luminus.log.every((entry) => entry.redirect === 'manual'),
    'redirects are followed by hand',
  );
  const passwordPost = luminus.log.find(
    (entry) => entry.method === 'POST' && entry.url.includes('/u/login/password'),
  );
  assert.equal(passwordPost.form.get('state'), STATE);
  assert.equal(passwordPost.form.get('username'), EMAIL);
});

test('the client reads the price information of a meter', async () => {
  const luminus = fakeLuminus();
  const client = new LuminusClient({ email: EMAIL, password: PASSWORD, fetch: luminus.fetch });
  const info = await client.getPriceInformation(EAN_ELECTRICITY);
  assert.equal(info.productName, 'Luminus Elektriciteit');
});

test('a wrong password is an authentication error', async () => {
  const luminus = fakeLuminus({ password: 'other' });
  const client = new LuminusClient({ email: EMAIL, password: PASSWORD, fetch: luminus.fetch });
  await assert.rejects(client.getMeters(), LuminusAuthError);
});

test('an unknown e-mail address is an authentication error', async () => {
  const luminus = fakeLuminus();
  const client = new LuminusClient({
    email: 'nobody@x.be',
    password: PASSWORD,
    fetch: luminus.fetch,
  });
  await assert.rejects(client.getMeters(), LuminusAuthError);
});

test('missing credentials fail before any request', async () => {
  const luminus = fakeLuminus();
  const client = new LuminusClient({ email: '', password: '', fetch: luminus.fetch });
  await assert.rejects(client.getMeters(), LuminusAuthError);
  assert.equal(luminus.log.length, 0);
});

test('an expired session logs in again once', async () => {
  const luminus = fakeLuminus({ expireAfter: 1 });
  const client = new LuminusClient({ email: EMAIL, password: PASSWORD, fetch: luminus.fetch });
  await client.getMeters();
  const info = await client.getPriceInformation(EAN_ELECTRICITY);
  assert.equal(info.productName, 'Luminus Elektriciteit');
  assert.equal(luminus.sessions(), 3, 'one login, one expiry, one new login');
});

test('a server error of the API is reported with its status', async () => {
  const luminus = fakeLuminus();
  const client = new LuminusClient({ email: EMAIL, password: PASSWORD, fetch: luminus.fetch });
  await assert.rejects(client.api('/myluminus/api/unknown'), (err) => {
    assert.ok(err instanceof LuminusError);
    assert.equal(err.status, 500);
    return true;
  });
});

test('the password never appears in an error message', async () => {
  const luminus = fakeLuminus({ password: 'other' });
  const client = new LuminusClient({ email: EMAIL, password: PASSWORD, fetch: luminus.fetch });
  await assert.rejects(client.getMeters(), (err) => !err.message.includes(PASSWORD));
});

test('the cookie jar honours the domain and the expiry of the cookies', () => {
  const jar = new CookieJar();
  jar.store('https://www.luminus.be/a', [
    'host=1; Path=/',
    'shared=2; Domain=.luminus.be; Path=/',
    'gone=3; Max-Age=0',
  ]);
  assert.equal(jar.header('https://www.luminus.be/b'), 'host=1; shared=2');
  assert.equal(jar.header('https://login.luminus.be/'), 'shared=2');
  assert.equal(jar.header('https://example.com/'), '');
  jar.store('https://www.luminus.be/', ['host=; Expires=Thu, 01 Jan 1970 00:00:00 GMT']);
  assert.equal(jar.header('https://www.luminus.be/'), 'shared=2');
});
