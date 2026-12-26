#!/usr/bin/env node
// Flags-off parity: the core CRM with every FF_* variable unset.
//
// Contacts list, create, and edit; the deals pipeline; the My Tasks board
// and its links; global search; CSV export. The follow-up queue stays
// hidden. GET /api/health is 200 and not degraded. POST /api/client-errors
// is 404, and no page requests it. A second server with no DATABASE_URL
// shows a clear message and does not crash; its health check is 200 and
// degraded. Then the same server is opened at 390×844 and axe-core
// checks the core screens for WCAG 2.1 A/AA, plus overflow, 44px targets,
// nav labels that fit, and a focused field that is not under the bottom nav.
// Read-only toward the outside world: no Stripe, no email, no SMS, no
// demo-setup, no migration.
//
// The database at OF_TEST_DATABASE_URL is RESET (public schema dropped).
// It must be a local Postgres. This script refuses a hosted URL and refuses
// to run when any FF_* variable is set in its own environment.
//
//   OF_TEST_DATABASE_URL=postgres://officeforge:officeforge@127.0.0.1:5432/officeforge_release \
//     node scripts/e2e-flags-off-parity.mjs
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REQUIRED_DB_OBJECTS } from '../app-v1/lib/health.mjs';
import { applyLocalSchema, isLocalDatabaseUrl } from '../app-v1/scripts/local-db.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const APP_DIR = join(ROOT, '..', 'app-v1');
const DB_URL = process.env.OF_TEST_DATABASE_URL?.trim();
const PORT = Number(process.env.OF_RELEASE_PORT || 3320);
const NO_DB_PORT = Number(process.env.OF_RELEASE_NODB_PORT || PORT + 1);
const BASE = `http://127.0.0.1:${PORT}`;
const NO_DB_BASE = `http://127.0.0.1:${NO_DB_PORT}`;
const OUT = process.env.E2E_OUT || join(ROOT, '..', 'shots');
const PASSCODE = randomBytes(12).toString('hex');
const CONTACT = 'ZZ Flags Off Contact';
const DEAL = 'ZZ Flags Off Deal';
const PHONE = '555-010-4242';

const setFlags = Object.keys(process.env).filter((k) => k.startsWith('FF_')).sort();
if (setFlags.length) {
  console.error(`refusing: FF_* is set in this process (${setFlags.join(', ')}). Unset every feature flag and run again.`);
  process.exit(1);
}
if (!DB_URL || !isLocalDatabaseUrl(DB_URL)) {
  console.error('Set OF_TEST_DATABASE_URL to a local Postgres database. This script resets that database and will not touch a hosted one.');
  process.exit(1);
}
if (!existsSync(join(APP_DIR, '.next', 'BUILD_ID'))) {
  console.error('No production build found. From app-v1 run npm run build first.');
  process.exit(1);
}

const failures = [];
const fail = (m) => { failures.push(m); console.error('FAIL:', m); };
const log = (...a) => console.log('•', ...a);

function childEnv(extra) {
  const env = {};
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.NODE_ENV = 'production';
  env.TZ = env.TZ || 'America/Chicago';
  Object.assign(env, extra);
  for (const key of Object.keys(env)) {
    if (key.startsWith('FF_')) delete env[key];
  }
  // Flags-off means these stay unset. A parent shell must not leak them in.
  for (const key of [
    'OF_DEMO_SETUP',
    'OF_CLIENT_ERRORS',
    'OFFICE_WEBHOOK_DELIVERY',
    'OFFICE_WEBHOOK_OUTBOUND_URL',
    'OFFICE_WEBHOOK_SIGNING_SECRET',
    'SYNC_API_KEY',
    'BLOB_READ_WRITE_TOKEN',
    'MY_TASKS_READ_TOKEN',
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
  ]) delete env[key];
  return env;
}

function startServer(port, extra) {
  const stderr = [];
  const child = spawn(process.execPath, [join(APP_DIR, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: APP_DIR,
    env: childEnv(extra),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', (d) => {
    stderr.push(String(d));
    if (stderr.join('').length > 12_000) stderr.shift();
  });
  child.stderrTail = () => stderr.join('').slice(-4_000);
  return child;
}

async function waitForServer(base, child, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (child.exitCode != null) throw new Error(`next start exited ${child.exitCode}\n${child.stderrTail()}`);
    try {
      const res = await fetch(`${base}/unlock`, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`next start did not come up\n${child.stderrTail()}`);
}

async function loadPlaywright() {
  const candidates = [
    join(APP_DIR, 'node_modules', 'playwright', 'index.mjs'),
    process.env.E2E_RUNNER_DIR ? join(process.env.E2E_RUNNER_DIR, 'node_modules', 'playwright', 'index.mjs') : '',
  ].filter(Boolean);
  for (const file of candidates) {
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  try {
    return await import('playwright');
  } catch {
    throw new Error('playwright is not installed. From app-v1 run npm ci, then npx playwright install chromium. Or set E2E_RUNNER_DIR to a folder that has playwright installed.');
  }
}

const QUEUE_LEAKS = [
  [/href="\/follow-ups"/, 'follow-up queue link'],
  [/Deals going cold/, 'follow-up cold-deals heading'],
  [/Nothing here sends reminders/, 'follow-up queue banner'],
];

async function quiet(page, where) {
  const html = await page.content();
  for (const [re, label] of QUEUE_LEAKS) {
    if (re.test(html)) fail(`${where}: ${label} is visible while FF_FOLLOW_UPS is off`);
  }
  const theme = await page.locator('html').getAttribute('data-theme');
  const mode = await page.locator('html').getAttribute('data-mode');
  if (theme !== 'navy') fail(`${where}: theme is ${theme}, want navy (FF_THEME unset)`);
  if (mode !== 'light') fail(`${where}: mode is ${mode}, want light (FF_THEME_MODE unset)`);
  const tabs = (await page.locator('nav.app-nav a').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  if (html.includes('This screen hit an error')) fail(`${where}: client error fallback is visible while OF_CLIENT_ERRORS is off`);
  if (html.includes('/api/client-errors')) fail(`${where}: client error reporter is in the page while OF_CLIENT_ERRORS is off`);
  if (tabs.some((t) => /follow-?ups/i.test(t))) fail(`${where}: nav shows Follow-ups (${tabs.join(' | ')})`);
  for (const need of ['Dashboard', 'Tasks', 'Pipeline', 'Workspace', 'Search']) {
    if (!tabs.includes(need)) fail(`${where}: missing nav item ${need} (${tabs.join(' | ')})`);
  }
  return tabs;
}

/** A response waiter must be caught immediately. Otherwise a click that is still waiting turns its timeout into an uncaught rejection. */
function settle(promise) {
  return promise.then(
    (value) => ({ ok: true, value }),
    (error) => ({ ok: false, error }),
  );
}

/**
 * Submit the form that owns this button.
 * On a phone the nav is fixed over the bottom of the page, and Playwright's
 * own scroll then parks the button under that bar (or under the next form),
 * so a pointer click never lands. requestSubmit runs the same React handler
 * the button would.
 */
async function submitControl(locator) {
  await locator.evaluate((el) => {
    const form = el.closest('form');
    if (!form) throw new Error('button is not in a form');
    if (typeof form.requestSubmit === 'function') form.requestSubmit(el);
    else form.submit();
  });
}

/** Client forms ignore fills that happen before React attaches. Wait until the control has a React prop. */
async function waitForHydrated(page, selector) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    return Object.getOwnPropertyNames(el).some((k) => k.startsWith('__reactProps') || k.startsWith('__reactFiber'));
  }, selector, { timeout: 20_000 });
}

async function signIn(page, base) {
  await page.goto(`${base}/unlock`, { waitUntil: 'domcontentloaded' });
  await waitForHydrated(page, 'input[type="password"]');
  // Password-manager autofill contract, checked in the rendered DOM.
  const fields = await page.evaluate(() => {
    const pw = document.querySelector('input[type="password"]');
    const form = pw?.closest('form');
    const user = form?.querySelector('input[autocomplete="username"]');
    return {
      method: form?.getAttribute('method'),
      submit: !!form?.querySelector('button[type="submit"]'),
      pwName: pw?.getAttribute('name'),
      pwAuto: pw?.getAttribute('autocomplete'),
      userName: user?.getAttribute('name'),
      userFirst: !!user && !!(user.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  if (fields.method !== 'post' || !fields.submit || fields.pwName !== 'password' || fields.pwAuto !== 'current-password'
    || fields.userName !== 'username' || !fields.userFirst) {
    fail(`unlock autofill attributes wrong: ${JSON.stringify(fields)}`);
  }
  await page.locator('input[type="password"]').fill(PASSCODE);
  // Enter submits the form (no click), as a password manager expects.
  await Promise.all([
    page.waitForURL((url) => url.origin === new URL(base).origin && (url.pathname === '/' || url.pathname === ''), { timeout: 30_000 }),
    page.locator('input[type="password"]').press('Enter'),
  ]);
}

async function checkSingleSubmit(page, base) {
  // Double-submit guard: one request per attempt while a request is in
  // flight. Enter, then a click, then a scripted second submit with the
  // first request held must send ONE request. Uses a wrong passcode.
  const failedBefore = failures.length;
  const gate = `${new URL(base).origin}/api/office-gate`;
  const pw = 'input[type="password"]';
  const button = 'form button[type="submit"]';
  const openUnlock = async () => {
    await page.goto(`${base}/unlock`, { waitUntil: 'domcontentloaded' });
    await waitForHydrated(page, pw);
  };
  const focusInfo = () => page.evaluate(({ pw, button }) => {
    const a = document.activeElement;
    const input = document.querySelector(pw);
    return {
      on: a === input ? 'passcode' : a === document.querySelector(button) ? 'button' : (a?.tagName || 'none').toLowerCase(),
      selected: a === input && input.value.length > 0 && input.selectionStart === 0 && input.selectionEnd === input.value.length,
      ariaDisabled: document.querySelector(button)?.getAttribute('aria-disabled'),
      disabled: document.querySelector(button)?.disabled,
    };
  }, { pw, button });

  await openUnlock();
  const region = () => page.evaluate(() => {
    const el = document.getElementById('unlock-status');
    const pwEl = document.querySelector('input[type="password"]');
    return { present: !!el, role: el?.getAttribute('role'), live: el?.getAttribute('aria-live'), text: el?.textContent ?? '', described: pwEl?.getAttribute('aria-describedby') };
  });
  const r0 = await region();
  if (!r0.present || r0.role !== 'alert' || r0.live !== 'assertive') fail(`unlock status live region missing before any message (${JSON.stringify(r0)})`);
  if (r0.described !== 'unlock-status') fail('passcode is not described by the status region');
  let posts = 0;
  const hold = async (route) => {
    posts += 1;
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  };
  await page.route(gate, hold);
  await page.locator(pw).fill('wrong-passcode-e2e');
  const done = page.waitForResponse((r) => r.url() === gate, { timeout: 15_000 });
  await page.locator(pw).press('Enter');
  // force: a real click on the aria-disabled button (Playwright would otherwise
  // wait until the first attempt ends, which is a legitimate new attempt).
  await page.locator(button).click({ force: true, timeout: 1_000 });
  const during = await focusInfo();
  await page.evaluate(() => document.querySelector('form')?.requestSubmit());
  const res = await done;
  await page.waitForTimeout(300);
  await page.unroute(gate, hold);
  if (during.ariaDisabled !== 'true') fail(`unlock button not aria-disabled while signing in (${JSON.stringify(during)})`);
  if (during.disabled) fail('unlock button uses disabled (drops focus); want aria-disabled');
  if (posts !== 1) fail(`unlock sent ${posts} sign-in requests for one attempt (want 1)`);
  if (res.status() !== 401) fail(`wrong passcode status ${res.status()} (want 401)`);
  await page.waitForFunction((b) => document.querySelector(b)?.getAttribute('aria-disabled') === 'false', button, { timeout: 5_000 })
    .catch(() => fail('unlock button stayed aria-disabled after a failed attempt'));

  // Focus after a 401, by keyboard and by mouse: on the passcode (selected)
  // or the button, never dropped to <body>.
  for (const how of ['keyboard', 'mouse']) {
    await openUnlock();
    await page.locator(pw).fill('wrong-passcode-e2e');
    const r = page.waitForResponse((x) => x.url() === gate, { timeout: 15_000 });
    if (how === 'keyboard') await page.locator(pw).press('Enter');
    else await page.locator(button).click();
    if ((await r).status() !== 401) fail(`${how}: wrong passcode did not return 401`);
    await page.waitForFunction((b) => document.querySelector(b)?.getAttribute('aria-disabled') === 'false', button, { timeout: 5_000 }).catch(() => {});
    const f = await focusInfo();
    if (f.on !== 'passcode' && f.on !== 'button') fail(`${how}: focus dropped to ${f.on} after a wrong passcode`);
    const rw = await region();
    if (rw.role !== 'alert' || rw.live !== 'assertive' || !rw.text.trim()) fail(`${how}: wrong-passcode message not in the live region (${JSON.stringify(rw)})`);
    if (f.on === 'passcode' && !f.selected) fail(`${how}: passcode refocused but not selected`);
  }

  // Network error: clear retry message, busy cleared, no unhandled rejection.
  await openUnlock();
  const pageErrors = [];
  const onErr = (e) => pageErrors.push(String(e));
  page.on('pageerror', onErr);
  await page.evaluate(() => { window.__ofUnhandled = 0; window.addEventListener('unhandledrejection', () => { window.__ofUnhandled += 1; }); });
  const abort = (route) => route.abort('internetdisconnected');
  await page.route(gate, abort);
  await page.locator(pw).fill('wrong-passcode-e2e');
  await page.locator(pw).press('Enter');
  await page.getByText('Could not reach the server. Check your connection and try again.').waitFor({ timeout: 10_000 })
    .catch(() => fail('no retry message after a network error'));
  await page.waitForTimeout(200);
  const net = await focusInfo();
  const rn = await region();
  if (rn.role !== 'alert' || rn.live !== 'assertive' || !/Could not reach the server/.test(rn.text)) fail(`network message not in the live region (${JSON.stringify(rn)})`);
  const rejections = await page.evaluate(() => window.__ofUnhandled);
  await page.unroute(gate, abort);
  page.off('pageerror', onErr);
  if (net.ariaDisabled !== 'false') fail(`busy not cleared after a network error (${JSON.stringify(net)})`);
  if (net.on !== 'passcode' && net.on !== 'button') fail(`focus dropped to ${net.on} after a network error`);
  if (rejections || pageErrors.length) fail(`unhandled rejection after a network error (${rejections}, ${pageErrors.join('; ')})`);
  if (failures.length === failedBefore) {
    log('ok', 'unlock: one request per attempt in flight, focus kept after 401 (keyboard and mouse), network error shows retry, status announced');
  }
}

async function shot(page, name) {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  log('screenshot', name);
}

const PHONE_VIEW = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function loadAxeBuilder() {
  const file = join(APP_DIR, 'node_modules', '@axe-core', 'playwright', 'dist', 'index.mjs');
  if (!existsSync(file)) {
    throw new Error('@axe-core/playwright is not installed. From app-v1 run npm ci.');
  }
  const mod = await import(pathToFileURL(file).href);
  return mod.default;
}

/** Core screens at a phone size: axe WCAG 2.1 A/AA, no sideways overflow,
 *  nav labels that fit, 44px controls and record links, and a focused
 *  field that is not hidden under the fixed bottom nav. */
async function runPhoneA11y(browser) {
  const AxeBuilder = await loadAxeBuilder();
  const context = await browser.newContext({
    viewport: PHONE_VIEW,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    timezoneId: 'America/Chicago',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  try {
    const scan = async (where) => {
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      for (const v of results.violations) {
        const nodes = v.nodes.slice(0, 3).map((n) => {
          const html = (n.html || '').replace(/\s+/g, ' ').slice(0, 100);
          return `${n.target.join(' ')} ${html}`;
        }).join(' | ');
        fail(`${where}: ${v.id} (${v.impact}) ${v.help} — ${nodes}`);
      }
      const layout = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const clipped = [];
        for (const span of document.querySelectorAll('nav.app-nav a span')) {
          if (span.scrollWidth > span.clientWidth + 1) clipped.push((span.textContent || '').trim());
        }
        const small = [];
        const consider = (el, linkOnly) => {
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none') return;
          const short = linkOnly ? r.height < 44 : (r.width < 44 || r.height < 44);
          if (!short) return;
          const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 60);
          small.push(`${name} ${Math.round(r.width)}x${Math.round(r.height)}`);
        };
        for (const el of document.querySelectorAll('nav.app-nav a')) consider(el, false);
        for (const el of document.querySelectorAll('main button, main input:not([type=hidden]):not([type=checkbox]):not([type=radio]), main select, main textarea')) consider(el, false);
        for (const el of document.querySelectorAll('main .dash-list a, main ul:not(.my-tasks-links):not(.my-tasks-steps) > li > a, main p > a:only-child')) consider(el, true);
        return {
          vw,
          vh: window.innerHeight,
          overflow: document.documentElement.scrollWidth > vw + 1,
          clipped,
          small: small.slice(0, 8),
          smallCount: small.length,
        };
      });
      if (layout.vw !== PHONE_VIEW.width || layout.vh !== PHONE_VIEW.height) {
        fail(`${where}: viewport is ${layout.vw}x${layout.vh}, want ${PHONE_VIEW.width}x${PHONE_VIEW.height}`);
      }
      if (layout.overflow) fail(`${where}: page is wider than the phone`);
      if (layout.clipped.length) fail(`${where}: nav label clipped (${layout.clipped.join(', ')})`);
      if (layout.smallCount) fail(`${where}: ${layout.smallCount} target(s) under 44px (${layout.small.join('; ')})`);
    };

    await page.goto(`${BASE}/unlock`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    await scan('unlock');
    await shot(page, 'phone-a11y-unlock');
    await signIn(page, BASE);

    const routes = [
      ['dashboard', '/'],
      ['workspace', '/workspace'],
      ['contact', '/contacts/bbbbbbbb-0000-4000-8000-000000000001'],
      ['company', '/companies/aaaaaaaa-0000-4000-8000-000000000001'],
      ['pipeline', '/pipeline'],
      ['search', '/search'],
      ['search results', '/search?q=Test'],
    ];
    for (const [where, path] of routes) {
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
      await page.locator('h1').first().waitFor();
      await scan(where);
    }
    await shot(page, 'phone-a11y-search');

    await page.goto(`${BASE}/pipeline`, { waitUntil: 'domcontentloaded' });
    await page.locator('input[aria-label="Deal name"]').focus();
    const placed = await page.evaluate(() => {
      const r = document.activeElement.getBoundingClientRect();
      const nav = document.querySelector('nav.app-nav')?.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, navTop: nav ? nav.top : null, vh: window.innerHeight };
    });
    if (placed.top < 0 || placed.bottom > placed.vh) {
      fail(`pipeline: focused deal name is off-screen (${JSON.stringify(placed)})`);
    }
    if (placed.navTop != null && placed.bottom > placed.navTop + 1) {
      fail(`pipeline: focused deal name sits under the nav (${JSON.stringify(placed)})`);
    }
    if (errors.length) fail(`phone page errors: ${errors.join(' | ')}`);
    log('ok', 'phone axe and layout at 390x844');
  } finally {
    await context.close();
  }
}

let browser;
let server;
let noDb;

try {
  log('applying local schema (database is reset; URL is not printed)');
  const counts = await applyLocalSchema(DB_URL, { reset: true, log: () => {} });
  if (!(counts.contacts >= 3 && counts.deals >= 3)) throw new Error('seed did not load');

  server = startServer(PORT, { DATABASE_URL: DB_URL, OFFICE_DEMO_PASSWORD: PASSCODE, DISABLE_DEMO_GATE: 'false' });
  await waitForServer(BASE, server);
  log('flags-off server up');

  const pw = await loadPlaywright();
  const launch = {
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
  };
  browser = await pw.chromium.launch(launch);
  const context = await browser.newContext({
    ...pw.devices['Pixel 7'],
    timezoneId: 'America/Chicago',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Hydration|#418|#425|#423|did not match/i.test(m.text())) errors.push(m.text().slice(0, 300));
  });
  page.on('request', (req) => {
    // Page fetches only. The explicit 404 probe below uses the API context and has no frame.
    if (req.frame() && req.url().includes('/api/client-errors')) fail(`client error capture ran with flags off (${req.url()})`);
  });

  const healthRes = await page.request.get(`${BASE}/api/health`);
  if (healthRes.status() !== 200) fail(`health status ${healthRes.status()} (want 200)`);
  const health = await healthRes.json();
  if (health.ok !== true || health.degraded !== false || health.database !== 'ok') fail(`health is not ok (${JSON.stringify(health).slice(0, 400)})`);
  if (!/^\d+\.\d+\.\d+$/.test(String(health.version ?? ''))) fail(`health version ${health.version}`);
  if (!(health.commit === null || /^[0-9a-f]{7,12}$/.test(health.commit))) fail(`health commit ${health.commit}`);
  for (const obj of REQUIRED_DB_OBJECTS) {
    if (health.objects?.[obj.name] !== true) fail(`health missing ${obj.name}`);
  }
  if (/postgres(ql)?:\/\/|password|secret|sk_live|sk_test|DATABASE_URL/i.test(JSON.stringify(health))) fail('health response leaked a secret');
  const clientErr = await page.request.post(`${BASE}/api/client-errors`, {
    data: { route: '/contacts/bbbbbbbb-0000-4000-8000-000000000001?q=pat@example.com', message: 'pat@example.com 228-555-0199', stack: 'x', version: '0.1.0', email: 'pat@example.com', phone: '228-555-0199', display_name: 'Jane Smith' },
  });
  if (clientErr.status() !== 404) fail(`client-errors status ${clientErr.status()} (want 404 while OF_CLIENT_ERRORS is unset)`);
  log('ok', 'health 200 with the office tables; client-errors 404 while the reporter is off');

  const setup = await page.request.post(`${BASE}/api/demo-setup`, { data: {} });
  if (setup.status() !== 404) fail(`demo-setup status ${setup.status()} (want 404 while OF_DEMO_SETUP is unset)`);

  await checkSingleSubmit(page, BASE);
  await signIn(page, BASE);
  await quiet(page, 'home');
  log('ok', 'signed in; theme is navy/light; follow-ups are not in the nav');

  await page.goto(`${BASE}/workspace`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Workspace' }).waitFor();
  await page.getByRole('link', { name: 'Test Office One' }).waitFor();
  await waitForHydrated(page, 'input[aria-label="Contact name"]');
  await quiet(page, 'workspace');
  const contactForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add contact' }) });
  await contactForm.getByLabel('Contact name').fill(CONTACT);
  await contactForm.getByLabel('Email (optional)').fill('zz-flags-off@example.com');
  await contactForm.getByLabel('Phone (optional)').fill('555-010-7777');
  await contactForm.getByLabel('Company').selectOption({ label: 'Gulf Coast Test Co' });
  const created = settle(page.waitForResponse((r) => r.url().endsWith('/api/contacts') && r.request().method() === 'POST'));
  await submitControl(contactForm.getByRole('button', { name: 'Add contact' }));
  const createdResult = await created;
  if (!createdResult.ok) throw createdResult.error;
  const createdRes = createdResult.value;
  const createdBody = await createdRes.json().catch(() => ({}));
  if (createdRes.status() !== 200) {
    throw new Error(`create contact status ${createdRes.status()} ${JSON.stringify(createdBody).slice(0, 240)}`);
  }
  const contactLink = page.getByRole('link', { name: CONTACT }).first();
  await contactLink.waitFor({ timeout: 30_000 });
  const contactHref = await contactLink.getAttribute('href');
  if (!contactHref || !contactHref.startsWith('/contacts/')) throw new Error(`contact link is ${contactHref}`);
  log('ok', 'contact listed and created');

  // The phone nav covers links in the long workspace list, so open the href directly.
  await page.goto(`${BASE}${contactHref}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: CONTACT }).waitFor();
  await waitForHydrated(page, 'input[aria-label="Contact name"]');
  const edit = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save contact' }) });
  await edit.getByLabel('Phone (optional)').fill(PHONE);
  const patched = settle(page.waitForResponse((r) => /\/api\/contacts\/[0-9a-f-]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH'));
  const reloaded = page.waitForNavigation({ waitUntil: 'domcontentloaded' });
  await submitControl(edit.getByRole('button', { name: 'Save contact' }));
  const patchedResult = await patched;
  if (!patchedResult.ok) throw patchedResult.error;
  const patchedRes = patchedResult.value;
  if (patchedRes.status() !== 200) throw new Error(`edit contact status ${patchedRes.status()}`);
  await reloaded;
  await page.getByRole('heading', { name: CONTACT }).waitFor();
  const goal = await page.locator('p.dash-goal').first().innerText();
  if (!goal.includes(PHONE)) fail(`edited phone is not on the contact (${goal})`);
  if (!goal.includes('Gulf Coast Test Co')) fail(`contact is not linked to its company (${goal})`);
  await shot(page, 'flags-off-contact');
  log('ok', 'contact edited');

  await page.goto(`${BASE}/pipeline`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Pipeline' }).waitFor();
  await page.getByText('Test Patio Project').waitFor();
  await waitForHydrated(page, 'input[aria-label="Deal name"]');
  const proposal = page.getByRole('listitem', { name: 'Proposal' });
  const proposalText = await proposal.innerText();
  if (!proposalText.includes('Test Patio Project') || !proposalText.includes('$12,500.00')) {
    fail(`proposal column total is wrong (${proposalText.split('\n').slice(0, 3).join(' / ')})`);
  }
  await quiet(page, 'pipeline');
  const dealForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add deal' }) });
  await dealForm.getByLabel('Deal name').fill(DEAL);
  await dealForm.getByLabel('Company').selectOption({ label: 'Gulf Coast Test Co' });
  await dealForm.getByLabel('Amount $ (optional)').fill('45');
  const dealPosted = settle(page.waitForResponse((r) => r.url().endsWith('/api/deals') && r.request().method() === 'POST'));
  await submitControl(dealForm.getByRole('button', { name: 'Add deal' }));
  const dealResult = await dealPosted;
  if (!dealResult.ok) throw dealResult.error;
  const dealRes = dealResult.value;
  if (dealRes.status() !== 200) fail(`create deal status ${dealRes.status()} ${(await dealRes.text()).slice(0, 180)}`);
  const fresh = page.getByRole('listitem', { name: 'New' });
  await fresh.getByText(DEAL).waitFor({ timeout: 30_000 });
  const newText = await fresh.innerText();
  if (!newText.includes('$45.00')) fail(`new column does not show the $45 deal (${newText.split('\n').slice(0, 4).join(' / ')})`);
  const card = page.locator('article.pipe-card', { hasText: DEAL });
  await card.getByLabel('Stage').selectOption({ label: 'Qualified' });
  const moved = settle(page.waitForResponse((r) => /\/api\/deals\/[0-9a-f-]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH'));
  await submitControl(card.getByRole('button', { name: 'Move' }));
  const movedResult = await moved;
  if (!movedResult.ok) throw movedResult.error;
  const movedRes = movedResult.value;
  if (movedRes.status() !== 200) fail(`move deal status ${movedRes.status()} ${(await movedRes.text()).slice(0, 180)}`);
  const qualified = page.getByRole('listitem', { name: 'Qualified' });
  await qualified.getByText(DEAL).waitFor({ timeout: 30_000 });
  await shot(page, 'flags-off-pipeline');
  log('ok', 'pipeline lists, creates, and moves a deal');

  await page.goto(`${BASE}/tasks`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'My Tasks' }).waitFor();
  for (const col of ['To do', 'Waiting on owner', 'In progress', 'Done']) {
    await page.getByRole('listitem', { name: col }).waitFor();
  }
  const links = page.locator('a.my-tasks-link');
  const linkCount = await links.count();
  if (linkCount < 1) fail('My Tasks board rendered no links');
  for (let i = 0; i < linkCount; i++) {
    const href = await links.nth(i).getAttribute('href');
    const label = (await links.nth(i).innerText()).trim();
    if (!href || !href.startsWith('https://')) fail(`My Tasks link ${i} is not an https URL (${href})`);
    if (!label) fail(`My Tasks link ${i} has no label`);
  }
  await quiet(page, 'tasks');
  await shot(page, 'flags-off-my-tasks');
  log('ok', `My Tasks board with ${linkCount} https links`);

  const followPage = await page.goto(`${BASE}/follow-ups`, { waitUntil: 'domcontentloaded' });
  if (!followPage || followPage.status() !== 404) fail(`follow-ups page status ${followPage?.status()} (want 404)`);
  const followHtml = await page.content();
  if (/Deals going cold|Nothing here sends reminders/.test(followHtml)) fail('follow-ups page rendered the queue while the flag is off');
  if (!/isn.t here/.test(followHtml)) fail('follow-ups page was not the not-found screen');
  const followApi = await page.request.get(`${BASE}/api/follow-ups`);
  const followBody = await followApi.json().catch(() => ({}));
  if (followApi.status() !== 404 || followBody.error !== 'follow_ups_disabled') {
    fail(`follow-ups API ${followApi.status()} ${JSON.stringify(followBody).slice(0, 160)}`);
  }
  log('ok', 'follow-up queue hidden');

  await page.goto(`${BASE}/search`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Search contacts, companies, deals, and tickets').fill('ZZ Flags Off');
  await page.locator('form[role="search"]').evaluate((form) => form.requestSubmit());
  await page.getByRole('link', { name: CONTACT }).waitFor({ timeout: 30_000 });
  await page.getByRole('link', { name: DEAL }).waitFor();
  await quiet(page, 'search');
  await shot(page, 'flags-off-search');
  log('ok', 'search finds the new contact and deal');

  await page.goto(`${BASE}/workspace`, { waitUntil: 'domcontentloaded' });
  await page.locator('a[href="/api/export/contacts"]').waitFor();
  for (const entity of ['contacts', 'companies', 'deals']) {
    const csv = await page.request.get(`${BASE}/api/export/${entity}`);
    const text = await csv.text();
    const type = csv.headers()['content-type'] || '';
    if (csv.status() !== 200 || !type.includes('text/csv')) fail(`${entity} export ${csv.status()} ${type} ${text.slice(0, 120)}`);
    if (entity === 'contacts' && !text.includes(CONTACT)) fail('contacts CSV is missing the new contact');
    if (entity === 'contacts' && !text.includes(PHONE)) fail('contacts CSV is missing the edited phone');
    if (entity === 'deals' && !text.includes(DEAL)) fail('deals CSV is missing the new deal');
    if (entity === 'deals' && !text.includes('45.00')) fail('deals CSV is missing the $45 amount');
    const disp = csv.headers()['content-disposition'] || '';
    if (!disp.includes(`oak-office-${entity}-`)) fail(`${entity} export filename missing (${disp})`);
  }
  log('ok', 'CSV export');

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`);

  await runPhoneA11y(browser);

  noDb = startServer(NO_DB_PORT, { OFFICE_DEMO_PASSWORD: PASSCODE, DISABLE_DEMO_GATE: 'false' });
  await waitForServer(NO_DB_BASE, noDb);
  const noDbPage = await browser.newContext({ ...pw.devices['Pixel 7'], timezoneId: 'America/Chicago' }).then((ctx) => ctx.newPage());
  const noDbErrors = [];
  noDbPage.on('pageerror', (e) => noDbErrors.push(String(e).slice(0, 300)));
  noDbPage.on('request', (req) => {
    if (req.frame() && req.url().includes('/api/client-errors')) fail(`client error capture ran with flags off and no database (${req.url()})`);
  });

  await signIn(noDbPage, NO_DB_BASE);
  const home = await noDbPage.goto(`${NO_DB_BASE}/`, { waitUntil: 'domcontentloaded' });
  if (!home || home.status() >= 500) fail(`home without database status ${home?.status()}`);
  const homeText = await noDbPage.locator('body').innerText();
  if (!/Database not configured/.test(homeText)) fail('home without a database does not say the database is not configured');
  await shot(noDbPage, 'flags-off-no-database');

  const pages = [
    ['/workspace', /Database not configured/],
    ['/pipeline', /no database is connected/],
    ['/search', /Search needs the database/],
    ['/contacts/duplicates', /Duplicate review needs the database/],
    ['/contacts/bbbbbbbb-0000-4000-8000-000000000001', /Database not configured/],
    ['/companies/aaaaaaaa-0000-4000-8000-000000000001', /Database not configured/],
    ['/setup', /What Oak Office still needs/],
    ['/tasks', /My Tasks/],
  ];
  for (const [path, re] of pages) {
    const res = await noDbPage.goto(`${NO_DB_BASE}${path}`, { waitUntil: 'domcontentloaded' });
    if (!res || res.status() >= 500) fail(`${path} without database status ${res?.status()}`);
    const text = await noDbPage.locator('body').innerText();
    if (!re.test(text)) fail(`${path} without database did not match ${re} (${text.slice(0, 180)})`);
  }
  const followMissing = await noDbPage.goto(`${NO_DB_BASE}/follow-ups`, { waitUntil: 'domcontentloaded' });
  if (!followMissing || followMissing.status() !== 404) fail(`follow-ups without database status ${followMissing?.status()} (want 404, not a crash)`);

  const noDbHealthRes = await noDbPage.request.get(`${NO_DB_BASE}/api/health`);
  if (noDbHealthRes.status() !== 200) fail(`health without database status ${noDbHealthRes.status()} (want 200, not a crash)`);
  const noDbHealth = await noDbHealthRes.json();
  if (noDbHealth.ok !== false || noDbHealth.degraded !== true || noDbHealth.database !== 'unavailable') {
    fail(`health without database is not degraded (${JSON.stringify(noDbHealth).slice(0, 400)})`);
  }
  for (const obj of REQUIRED_DB_OBJECTS) {
    if (noDbHealth.objects?.[obj.name] !== false) fail(`health without database reported ${obj.name} present`);
  }
  if (/postgres(ql)?:\/\/|password|secret|sk_live|sk_test|DATABASE_URL/i.test(JSON.stringify(noDbHealth))) fail('health without database leaked a secret');
  const noDbClientErr = await noDbPage.request.post(`${NO_DB_BASE}/api/client-errors`, {
    data: { message: 'pat@example.com', email: 'pat@example.com' },
  });
  if (noDbClientErr.status() !== 404) fail(`client-errors without database status ${noDbClientErr.status()} (want 404)`);

  const api = await noDbPage.request.get(`${NO_DB_BASE}/api/contacts`);
  const apiBody = await api.json().catch(() => ({}));
  if (api.status() !== 503 || apiBody.error !== 'database_not_configured') {
    fail(`contacts API without database ${api.status()} ${JSON.stringify(apiBody).slice(0, 200)}`);
  }
  if (typeof apiBody.message !== 'string' || !apiBody.message.includes('DATABASE_URL')) {
    fail('contacts API without database has no clear DATABASE_URL message');
  }
  const dumped = JSON.stringify(apiBody);
  if (/postgres:\/\//i.test(dumped) || /stack|secret|password/i.test(dumped)) {
    fail('contacts API without database leaked connection details');
  }
  const exportRes = await noDbPage.request.get(`${NO_DB_BASE}/api/export/contacts`);
  if (exportRes.status() !== 503) fail(`export without database status ${exportRes.status()} (want 503, not a crash)`);
  const tasks = await noDbPage.goto(`${NO_DB_BASE}/tasks`, { waitUntil: 'domcontentloaded' });
  if (!tasks || tasks.status() >= 500) fail(`tasks without database status ${tasks?.status()}`);
  if (await noDbPage.locator('a.my-tasks-link').count() < 1) fail('My Tasks links disappeared when the database is missing');
  if (noDbErrors.length) fail(`page errors without database: ${noDbErrors.join(' | ')}`);
  log('ok', 'missing DATABASE_URL shows a clear message, health is degraded, and the reporter stays off');
} catch (e) {
  const msg = e?.message ? String(e.message).split('\n')[0] : String(e);
  fail(msg);
  console.error(e);
  if (browser) {
    const open = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.isClosed());
    if (open) await shot(open, 'flags-off-failed').catch(() => {});
  }
}

server?.kill('SIGTERM');
noDb?.kill('SIGTERM');
await browser?.close().catch(() => {});

if (failures.length) {
  console.error(`${failures.length} check(s) failed`);
  if (server?.stderrTail) console.error(server.stderrTail());
  process.exit(1);
}
console.log('• flags-off parity passed');
