// Password-manager autofill guard (Apple Passwords, Google Password Manager,
// Samsung Pass, 1Password, ...). Every sign-in surface must be a real POST
// <form> with a submit button and the standard autocomplete tokens, or
// managers will not offer to save or fill it. See docs/AUTH_FORMS.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createUnlockSubmitter } from '../lib/unlock-submit.mjs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const unlock = readFileSync(join(ROOT, 'app', 'unlock', 'page.tsx'), 'utf8');

function tag(src, re) {
  const m = src.match(re);
  assert.ok(m, `missing ${re}`);
  return m[0];
}

test('unlock is a real POST form that submits on Enter', () => {
  const form = tag(unlock, /<form\b[^>]*>/);
  assert.match(form, /method="post"/);
  assert.match(form, /onSubmit=\{unlock\}/);
  assert.doesNotMatch(form, /\baction="[^"]*\?/, 'action must not put fields in a query string');
  const body = unlock.slice(unlock.indexOf('<form'), unlock.indexOf('</form>'));
  assert.match(body, /<button type="submit"/, 'submit button inside the form');
  assert.match(unlock, /e\.preventDefault\(\)/);
});

test('unlock passcode field carries current-password autofill attributes', () => {
  const pw = tag(unlock, /<input type="password"[\s\S]*?\/>/);
  assert.match(pw, /name="password"/);
  assert.match(pw, /id="office-passcode"/);
  assert.match(pw, /autoComplete="current-password"/);
  assert.doesNotMatch(pw, /autoComplete="off"/);
});

test('unlock has a username field for the saved credential, which is never sent', () => {
  const user = tag(unlock, /<input type="text" name="username"[\s\S]*?\/>/);
  assert.match(user, /autoComplete="username"/);
  assert.match(user, /name="username"/);
  assert.match(user, /\bhidden\b/);
  // Must come before the password field so managers pair them.
  assert.ok(unlock.indexOf('autoComplete="username') < unlock.indexOf('type="password"'));
  // Auth logic unchanged: the request body is still only the passcode.
  // Request body is checked as behaviour below (lib/unlock-submit.mjs).
  assert.match(readFileSync(join(ROOT, 'lib', 'unlock-submit.mjs'), 'utf8'), /body: JSON\.stringify\(\{ password \}\)/);
});

test('unlock form posts to its own page, never to the JSON API', () => {
  // A no-JS submit must re-render /unlock. Pointing it at /api/office-gate
  // would send a form-encoded body the API does not read and show raw JSON.
  const form = tag(unlock, /<form\b[^>]*>/);
  assert.match(form, /\baction="\/unlock"/);
});

test('hidden username is fixed, read-only and out of the tab order', () => {
  const user = tag(unlock, /<input type="text" name="username"[\s\S]*?\/>/);
  assert.match(user, /\bvalue="[^"\s][^"]*"/, 'non-empty fixed value labels the saved credential');
  assert.match(user, /\breadOnly\b/);
  assert.match(user, /\btabIndex=\{-1\}/);
  assert.doesNotMatch(user, /\bonChange=/, 'nothing may edit the fixed value');
});

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|jsx)$/.test(f)) out.push(p);
  }
  return out;
}

test('every password field in the app has an autofill token and sits in a form', () => {
  const bad = [];
  for (const file of [...walk(join(ROOT, 'app')), ...walk(join(ROOT, 'components'))]) {
    const src = readFileSync(file, 'utf8');
    for (const m of [...src.matchAll(/<input\b[\s\S]*?\/>/g)].filter((x) => /type="password"/.test(x[0]))) {
      const at = file.replace(ROOT, '');
      if (!/autoComplete="(current-password|new-password)"/.test(m[0])) bad.push(`${at}: no current-password/new-password`);
      if (!/name="[^"]+"/.test(m[0])) bad.push(`${at}: no name`);
      const before = src.slice(0, m.index);
      if (before.lastIndexOf('<form') <= before.lastIndexOf('</form>')) bad.push(`${at}: not inside a <form>`);
    }
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

// ---- Behaviour: the submit logic (lib/unlock-submit.mjs) ----------------

const MESSAGES = { working: 'W', wrong: 'X', network: 'N' };
const SECRET = 'hunter2-passcode';

function harness({ responses = [] } = {}) {
  const calls = { fetch: [], navigate: [], busy: [], msg: [], failed: 0 };
  const pending = [];
  const fetchImpl = (url, init) => {
    calls.fetch.push({ url, init });
    const next = responses.shift() ?? 'hold';
    if (next === 'hold') return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    if (next === 'throw') return Promise.reject(new TypeError('Failed to fetch'));
    return Promise.resolve({ ok: next === 200, status: next });
  };
  const s = createUnlockSubmitter({
    fetchImpl,
    navigate: (to) => calls.navigate.push(to),
    onBusy: (b) => calls.busy.push(b),
    onMessage: (m) => calls.msg.push(m),
    onFailed: () => { calls.failed += 1; },
    messages: MESSAGES,
  });
  return { s, calls, pending };
}

// Fail if anything logs the passcode or touches web storage.
function watchLeaks() {
  const seen = [];
  const orig = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    orig[k] = console[k];
    console[k] = (...args) => { seen.push(`console.${k}: ${args.map(String).join(' ')}`); };
  }
  const storage = () => new Proxy({}, { get: (_, prop) => { seen.push(`storage.${String(prop)}`); return () => {}; } });
  const had = { localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), sessionStorage: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage') };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { seen.push('localStorage'); return storage(); } });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get: () => { seen.push('sessionStorage'); return storage(); } });
  return () => {
    for (const k of Object.keys(orig)) console[k] = orig[k];
    for (const [k, d] of Object.entries(had)) {
      if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
    }
    return seen;
  };
}

test('one request per attempt while a request is in flight; body is only the passcode', { timeout: 5_000 }, async () => {
  const stop = watchLeaks();
  const { s, calls, pending } = harness();
  const first = s.submit(SECRET);
  // A second submit must resolve 'ignored' right away, not queue a request.
  const settle = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('still pending'), 50))]);
  assert.equal(await settle(s.submit(SECRET)), 'ignored');
  assert.equal(await settle(s.submit(SECRET)), 'ignored');
  assert.equal(calls.fetch.length, 1);
  // Release every request this test may have started, so nothing hangs.
  for (const p of pending.slice(1)) p.resolve({ ok: false, status: 401 });
  assert.equal(calls.fetch[0].url, '/api/office-gate');
  assert.deepEqual(JSON.parse(calls.fetch[0].init.body), { password: SECRET });
  assert.equal(calls.fetch[0].init.method, 'POST');
  assert.equal(calls.fetch[0].init.headers['Content-Type'], 'application/json');
  assert.equal(s.isBusy(), true);
  pending[0].resolve({ ok: false, status: 401 });
  assert.equal(await first, 'wrong');
  const seen = stop();
  assert.deepEqual(seen, [], 'no console output or web storage access');
});

test('a wrong passcode releases the lock, clears busy and refocuses', { timeout: 5_000 }, async () => {
  const stop = watchLeaks();
  const { s, calls } = harness({ responses: [401, 401] });
  assert.equal(await s.submit(SECRET), 'wrong');
  assert.equal(s.isBusy(), false);
  assert.deepEqual(calls.busy, [true, false]);
  assert.deepEqual(calls.msg, ['W', 'X']);
  assert.equal(calls.failed, 1, 'onFailed (refocus the passcode) runs once');
  assert.equal(await s.submit(SECRET), 'wrong', 'the next attempt is sent');
  assert.equal(calls.fetch.length, 2);
  assert.deepEqual(stop(), []);
});

test('a network error shows the retry message, clears busy and does not reject', { timeout: 5_000 }, async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  const stop = watchLeaks();
  try {
    const { s, calls } = harness({ responses: ['throw', 401] });
    assert.equal(await s.submit(SECRET), 'network');
    assert.deepEqual(calls.msg, ['W', 'N']);
    assert.deepEqual(calls.busy, [true, false]);
    assert.equal(calls.failed, 1);
    assert.equal(s.isBusy(), false);
    assert.equal(await s.submit(SECRET), 'wrong', 'retry works after a network error');
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(unhandled, []);
    assert.deepEqual(stop(), []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('success navigates to / only, with no passcode in the URL, and stays locked', { timeout: 5_000 }, async () => {
  const stop = watchLeaks();
  const { s, calls } = harness({ responses: [200] });
  assert.equal(await s.submit(SECRET), 'ok');
  assert.deepEqual(calls.navigate, ['/']);
  assert.equal(calls.failed, 0);
  assert.deepEqual(calls.busy, [true]);
  const second = await Promise.race([s.submit(SECRET), new Promise((r) => setTimeout(() => r('still pending'), 50))]);
  assert.equal(second, 'ignored', 'no second request while navigating');
  assert.equal(calls.fetch.length, 1);
  assert.deepEqual(stop(), []);
});

// ---- Behaviour: render the real page and inspect the markup -----------

async function renderUnlock() {
  const ts = (await import('typescript')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { createElement } = await import('react');
  const src = readFileSync(join(ROOT, 'app', 'unlock', 'page.tsx'), 'utf8')
    .replace("'@/lib/unlock-submit.mjs'", `'${pathToFileURL(join(ROOT, 'lib', 'unlock-submit.mjs')).href}'`);
  const out = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const file = join(ROOT, 'tests', `.render-unlock-${process.pid}.mjs`);
  writeFileSync(file, out);
  try {
    const mod = await import(pathToFileURL(file).href);
    return renderToStaticMarkup(createElement(mod.default));
  } finally {
    unlinkSync(file);
  }
}

function attrs(tagHtml) {
  const o = {};
  for (const m of tagHtml.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) o[m[1].toLowerCase()] = m[2] ?? '';
  return o;
}

test('rendered sign-in markup carries the autofill contract', async () => {
  const html = await renderUnlock();
  const forms = [...html.matchAll(/<form\b[^>]*>/g)];
  assert.equal(forms.length, 1);
  const form = attrs(forms[0][0]);
  assert.equal(form.method, 'post');
  assert.equal(form.action, '/unlock');
  assert.notEqual(form.autocomplete, 'off', 'form must not turn autofill off');
  const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map((m) => attrs(m[0]));
  for (const i of inputs) assert.notEqual(i.autocomplete, 'off');
  const user = inputs.find((i) => i.name === 'username');
  const pw = inputs.find((i) => i.type === 'password');
  assert.ok(user && pw);
  assert.equal(user.autocomplete, 'username');
  assert.ok(user.value && user.value.trim(), 'fixed non-empty username');
  assert.ok('readonly' in user && 'hidden' in user);
  assert.equal(user.tabindex, '-1');
  assert.ok(inputs.indexOf(user) < inputs.indexOf(pw), 'username before password');
  assert.equal(pw.name, 'password');
  assert.equal(pw.id, 'office-passcode');
  assert.equal(pw.autocomplete, 'current-password');
  const btn = attrs(html.match(/<button\b[^>]*>/)[0]);
  assert.equal(btn.type, 'submit');
  assert.ok(!('disabled' in btn), 'button keeps focus: aria-disabled, never disabled');
  assert.equal(btn['aria-disabled'], 'false');
});

test('the page never logs, stores or navigates with the passcode', () => {
  assert.doesNotMatch(unlock, /\bconsole\./);
  assert.doesNotMatch(unlock, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.match(unlock, /navigate: \(to\) => \{ window\.location\.href = to; \}/);
  const navLines = unlock.split('\n').filter((l) => /location|href|router\.|history\.|URLSearchParams|encodeURIComponent/.test(l));
  for (const l of navLines) assert.doesNotMatch(l, /password/, `navigation must not carry the passcode: ${l.trim()}`);
  assert.match(unlock, /submitter\.current\?\.submit\(password\)/);
  assert.match(unlock, /onFailed: \(\) => \{[\s\S]*?el\.focus\(\);[\s\S]*?el\.select\(\);/);
  assert.match(unlock, /ref=\{passcodeRef\}/);
  const libSrc = readFileSync(join(ROOT, 'lib', 'unlock-submit.mjs'), 'utf8');
  assert.doesNotMatch(libSrc, /\bconsole\.|localStorage|sessionStorage/);
});

// ---- Behaviour: the page's state wiring, rendered through tiny hooks ----
// The page is rendered with real react-dom/server, but `react`'s hooks and
// the submit lib are swapped for recording shims. That lets the test call
// the same onBusy/onMessage the page hands to the lib, then re-render and
// inspect what a person (and a screen reader) would get.

async function mountUnlock() {
  const ts = (await import('typescript')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const reactRuntime = pathToFileURL(join(ROOT, 'node_modules', 'react', 'jsx-runtime.js')).href;
  const tag = `${process.pid}-${Math.random().toString(36).slice(2)}`;
  const hooksFile = join(ROOT, 'tests', `.unlock-hooks-${tag}.mjs`);
  const libFile = join(ROOT, 'tests', `.unlock-lib-${tag}.mjs`);
  const pageFile = join(ROOT, 'tests', `.unlock-page-${tag}.mjs`);
  writeFileSync(hooksFile, `
    const h = globalThis.__unlockHooks;
    export function useState(init) {
      const i = h.i++;
      if (!(i in h.vals)) h.vals[i] = init;
      return [h.vals[i], (v) => { h.vals[i] = typeof v === 'function' ? v(h.vals[i]) : v; }];
    }
    export function useRef(init) {
      const i = h.i++;
      if (!(i in h.vals)) h.vals[i] = { current: init };
      return h.vals[i];
    }
  `);
  writeFileSync(libFile, `
    export function createUnlockSubmitter(deps) {
      globalThis.__unlockDeps = deps;
      return { isBusy: () => false, submit: async () => 'ignored' };
    }
  `);
  const src = readFileSync(join(ROOT, 'app', 'unlock', 'page.tsx'), 'utf8')
    .replace("'@/lib/unlock-submit.mjs'", `'${pathToFileURL(libFile).href}'`)
    .replace("from 'react';", `from '${pathToFileURL(hooksFile).href}';`);
  const out = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, jsxImportSource: undefined, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText
    .replace(/from ["']react\/jsx-runtime["']/, `from '${reactRuntime}'`);
  writeFileSync(pageFile, out);
  globalThis.__unlockHooks = { i: 0, vals: {} };
  globalThis.__unlockDeps = null;
  try {
    const mod = await import(pathToFileURL(pageFile).href);
    const render = () => { globalThis.__unlockHooks.i = 0; return renderToStaticMarkup(mod.default()); };
    const first = render();
    return { first, render, deps: globalThis.__unlockDeps };
  } finally {
    for (const f of [hooksFile, libFile, pageFile]) unlinkSync(f);
  }
}

function statusRegion(html) {
  const m = html.match(/<p\b[^>]*id="unlock-status"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(m, 'status region is always rendered');
  return { ...attrs(m[0].slice(0, m[0].indexOf('>') + 1)), text: m[1] };
}

test('status messages render in a persistent assertive live region', async () => {
  const { first, render, deps } = await mountUnlock();
  const r0 = statusRegion(first);
  assert.equal(r0.role, 'alert');
  assert.equal(r0['aria-live'], 'assertive');
  assert.equal(r0.text, '', 'empty until there is something to say');
  const pw = attrs(first.match(/<input\b[^>]*type="password"[^>]*>/)[0]);
  assert.equal(pw['aria-describedby'], 'unlock-status');
  assert.ok(deps, 'page hands its callbacks to createUnlockSubmitter');
  deps.onMessage(deps.messages.wrong);
  const r1 = statusRegion(render());
  assert.equal(r1.text, 'Wrong passcode. Try again.');
  assert.equal(r1.role, 'alert');
  assert.equal(r1['aria-live'], 'assertive');
  deps.onMessage(deps.messages.network);
  assert.equal(statusRegion(render()).text, 'Could not reach the server. Check your connection and try again.');
});

test('busy state drives aria-disabled on the submit button', async () => {
  const { first, render, deps } = await mountUnlock();
  const b0 = attrs(first.match(/<button\b[^>]*>/)[0]);
  assert.equal(b0['aria-disabled'], 'false');
  deps.onBusy(true);
  const b1 = attrs(render().match(/<button\b[^>]*>/)[0]);
  assert.equal(b1['aria-disabled'], 'true');
  assert.equal(b1['aria-busy'], 'true');
  assert.ok(!('disabled' in b1), 'never disabled: it would drop focus');
  deps.onBusy(false);
  assert.equal(attrs(render().match(/<button\b[^>]*>/)[0])['aria-disabled'], 'false');
});

test('the page passes the exact status copy and wires onFailed to the passcode', async () => {
  const { deps } = await mountUnlock();
  assert.deepEqual(deps.messages, {
    working: 'Unlocking…',
    wrong: 'Wrong passcode. Try again.',
    network: 'Could not reach the server. Check your connection and try again.',
  });
  let focused = 0; let selected = 0;
  // passcodeRef is the 4th hook (password, msg, busy, passcodeRef).
  globalThis.__unlockHooks.vals[3].current = { focus: () => { focused += 1; }, select: () => { selected += 1; } };
  deps.onFailed();
  assert.equal(focused, 1);
  assert.equal(selected, 1);
});
