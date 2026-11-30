// -----------------------------------------------------------------------------
// My Luminus client (cloud).
//
// Luminus publishes no public API: this client speaks to the web customer
// area like a browser, as the Home Assistant integration "My Luminus -
// Pricing" does:
//
//   1. GET  www.luminus.be/myluminus/nl → redirected to the Auth0 login page
//      login.luminus.be/u/login/identifier?state=… (the `state` is kept);
//   2. POST login.luminus.be/u/login/identifier (the e-mail address);
//   3. POST login.luminus.be/u/login/password (the password) → redirected
//      back to www.luminus.be, which sets the session cookies;
//   4. GET  www.luminus.be/myluminus/api/meter-readings/available-sources
//      → the EAN meters of the account;
//   5. GET  www.luminus.be/myluminus/api/price-information/<ean>
//      → the product and the rates of the contract of one meter.
//
// The session lives in cookies: a minimal cookie jar follows the redirects by
// hand (fetch hides the Set-Cookie of the intermediate hops otherwise). A 401
// or 403 on the API means the session expired: the client logs in again once.
//
// `fetch` is injectable, so the tests run the whole flow without network.
// The password is never logged, nor the e-mail address.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'luminus' });

export const WEB_BASE = 'https://www.luminus.be';
export const LOGIN_BASE = 'https://login.luminus.be';
export const METERS_PATH = '/myluminus/api/meter-readings/available-sources';
export const PRICE_PATH = '/myluminus/api/price-information/';

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 15;

// The customer area sits behind a web application firewall that turns away
// clients not looking like a browser.
const BROWSER_HEADERS = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'nl,fr;q=0.8,en;q=0.5',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
};

/** The service answered, but not with what was expected. */
export class LuminusError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'LuminusError';
    this.status = status;
  }
}

/** The credentials were refused. */
export class LuminusAuthError extends LuminusError {
  constructor(message = 'Login refused by My Luminus') {
    super(message);
    this.name = 'LuminusAuthError';
  }
}

/**
 * Minimal cookie jar: name/value per domain, `Domain` attribute honoured,
 * expired cookies removed. Paths are not tracked: every cookie of the domain
 * is sent, which is what the login flow needs.
 */
export class CookieJar {
  constructor() {
    this.cookies = new Map(); // `${domain}|${name}` -> { domain, hostOnly, name, value }
  }

  store(url, setCookieHeaders) {
    const host = new URL(url).hostname;
    for (const header of setCookieHeaders) {
      const [pair, ...attributes] = header.split(';');
      const separator = pair.indexOf('=');
      if (separator <= 0) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      let domain = host;
      let hostOnly = true;
      let expired = false;
      for (const attribute of attributes) {
        const [rawKey, ...rest] = attribute.split('=');
        const key = rawKey.trim().toLowerCase();
        const attributeValue = rest.join('=').trim();
        if (key === 'domain' && attributeValue) {
          domain = attributeValue.replace(/^\./, '').toLowerCase();
          hostOnly = false;
        } else if (key === 'max-age' && Number(attributeValue) <= 0) {
          expired = true;
        } else if (key === 'expires' && Date.parse(attributeValue) < Date.now()) {
          expired = true;
        }
      }
      const id = `${domain}|${name}`;
      if (expired) {
        this.cookies.delete(id);
      } else {
        this.cookies.set(id, { domain, hostOnly, name, value });
      }
    }
  }

  header(url) {
    const host = new URL(url).hostname;
    return [...this.cookies.values()]
      .filter((cookie) =>
        cookie.hostOnly
          ? host === cookie.domain
          : host === cookie.domain || host.endsWith(`.${cookie.domain}`),
      )
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join('; ');
  }

  clear() {
    this.cookies.clear();
  }
}

function setCookiesOf(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie();
  }
  const single = response.headers.get('set-cookie');
  return single ? [single] : [];
}

const isRedirect = (status) => status >= 300 && status < 400;

export class LuminusClient {
  /**
   * @param {{ email: string, password: string, fetch?: typeof fetch }} options
   */
  constructor({ email, password, fetch: fetchImpl = globalThis.fetch }) {
    this.email = email;
    this.password = password;
    this.fetch = fetchImpl;
    this.jar = new CookieJar();
    this.loggedIn = false;
  }

  /**
   * One request with the cookies of the jar, following the redirects by hand
   * so every hop stores its cookies. Resolves the last response and its URL.
   */
  async request(url, { method = 'GET', headers = {}, form } = {}) {
    let currentUrl = url;
    let currentMethod = method;
    let body = form ? new URLSearchParams(form).toString() : undefined;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const cookie = this.jar.header(currentUrl);
      const response = await this.fetch(currentUrl, {
        method: currentMethod,
        headers: {
          ...BROWSER_HEADERS,
          ...headers,
          ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      this.jar.store(currentUrl, setCookiesOf(response));
      const location = response.headers.get('location');
      if (!isRedirect(response.status) || !location) {
        return { response, url: currentUrl };
      }
      currentUrl = new URL(location, currentUrl).toString();
      // Like a browser: 303 (and 301/302 after a POST) continue with a GET.
      if (response.status !== 307 && response.status !== 308) {
        currentMethod = 'GET';
        body = undefined;
      }
    }
    throw new LuminusError('Too many redirects');
  }

  /** Log in to My Luminus (Auth0 universal login, e-mail then password). */
  async login() {
    this.loggedIn = false;
    this.jar.clear();
    if (!this.email || !this.password) {
      throw new LuminusAuthError('E-mail address and password are required');
    }

    const start = await this.request(`${WEB_BASE}/myluminus/nl`);
    const loginUrl = new URL(start.url);
    const state = loginUrl.searchParams.get('state');
    if (loginUrl.origin !== LOGIN_BASE || !state) {
      throw new LuminusError(`Login page not reached (HTTP ${start.response.status})`);
    }

    const identifier = await this.request(
      `${LOGIN_BASE}/u/login/identifier?${new URLSearchParams({ state })}`,
      {
        method: 'POST',
        headers: {
          Origin: LOGIN_BASE,
          Referer: `${LOGIN_BASE}/u/login/identifier?state=${state}`,
        },
        form: {
          state,
          username: this.email,
          'js-available': 'false',
          'webauthn-available': 'false',
          'is-brave': 'false',
          'webauthn-platform-available': 'false',
          action: 'default',
        },
      },
    );
    if (identifier.response.status >= 400) {
      throw new LuminusAuthError('E-mail address refused by My Luminus');
    }

    const password = await this.request(
      `${LOGIN_BASE}/u/login/password?${new URLSearchParams({ state })}`,
      {
        method: 'POST',
        headers: {
          Origin: LOGIN_BASE,
          Referer: `${LOGIN_BASE}/u/login/password?state=${state}`,
        },
        form: { state, username: this.email, password: this.password, action: 'default' },
      },
    );
    // A wrong password re-renders the login form (HTTP 400) on login.luminus.be.
    // A success ends on www.luminus.be — sometimes on an HTTP 500 of the home
    // page, while the session is nevertheless open: the API call that follows
    // is the real check.
    if (new URL(password.url).origin !== WEB_BASE) {
      throw new LuminusAuthError();
    }
    this.loggedIn = true;
    logger.info('Logged in to My Luminus');
  }

  /** GET a My Luminus API path as JSON, logging in (again) when needed. */
  async api(path) {
    if (!this.loggedIn) {
      await this.login();
    }
    let { response } = await this.apiRequest(path);
    if (response.status === 401 || response.status === 403 || isRedirect(response.status)) {
      logger.info('My Luminus session expired, logging in again');
      await this.login();
      ({ response } = await this.apiRequest(path));
      if (response.status === 401 || response.status === 403 || isRedirect(response.status)) {
        this.loggedIn = false;
        throw new LuminusAuthError('My Luminus refused the session after login');
      }
    }
    if (!response.ok) {
      throw new LuminusError(`My Luminus answered HTTP ${response.status}`, response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new LuminusError('My Luminus answered something else than JSON');
    }
  }

  async apiRequest(path) {
    // No redirect follow-up here: a session that expired redirects to the
    // login page, read as "log in again" by api().
    const url = `${WEB_BASE}${path}`;
    const cookie = this.jar.header(url);
    const response = await this.fetch(url, {
      method: 'GET',
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    this.jar.store(url, setCookiesOf(response));
    return { response };
  }

  /** The EAN meters of the account: `[{ ean, energyType, sources }]`. */
  async getMeters() {
    const data = await this.api(METERS_PATH);
    const meters = Array.isArray(data) ? data : data?.meters;
    if (!Array.isArray(meters)) {
      throw new LuminusError('Unexpected answer to the meter list');
    }
    return meters.filter((meter) => meter && meter.ean);
  }

  /** Product and rates of the contract of one meter. */
  async getPriceInformation(ean) {
    return this.api(`${PRICE_PATH}${encodeURIComponent(ean)}`);
  }
}
