// Safe delete (study #10 / #6): NEXT_PUBLIC_OF_SAFE_DELETE (lib/safe-delete.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confirmQuestion, focusAfterDelete, focusPlan, headingBefore, isSafeDeleteEnabled, nextDeleteState, pickFocusTarget, stepLabel } from '../lib/safe-delete.mjs';

test('flag is off unless on/1/true/yes', () => {
  for (const v of ['on', 'ON', ' on ', '1', 'true', 'yes']) assert.equal(isSafeDeleteEnabled(v), true, v);
  for (const v of [undefined, null, '', 'off', '0', 'false']) assert.equal(isSafeDeleteEnabled(v), false, String(v));
});

test('question names the record and says it is permanent', () => {
  assert.equal(confirmQuestion('board item', 'Call Harbor View HOA'), 'Delete board item “Call Harbor View HOA”? This can\'t be undone.');
  assert.equal(confirmQuestion('task', ''), 'Delete this task? This can\'t be undone.');
  assert.equal(confirmQuestion('task', null), 'Delete this task? This can\'t be undone.');
  const long = confirmQuestion('note', 'x'.repeat(200));
  assert.ok(long.includes('…') && long.length < 120);
});

test('state machine: no delete without an explicit confirm', () => {
  assert.equal(nextDeleteState('idle', 'ask'), 'confirming');
  assert.equal(nextDeleteState('idle', 'confirm'), 'idle', 'cannot skip the question');
  assert.equal(nextDeleteState('confirming', 'keep'), 'idle');
  assert.equal(nextDeleteState('confirming', 'escape'), 'idle');
  assert.equal(nextDeleteState('confirming', 'confirm'), 'deleting');
  assert.equal(nextDeleteState('deleting', 'failed'), 'confirming');
  assert.equal(nextDeleteState('deleting', 'done'), 'done');
  assert.equal(nextDeleteState('deleting', 'keep'), 'deleting', 'no double action mid-delete');
});

test('every DELETE in Forms.tsx goes through SafeDeleteButton', () => {
  const src = readFileSync(new URL('../components/Forms.tsx', import.meta.url), 'utf8');
  const deletes = (src.match(/method: 'DELETE'/g) ?? []).length;
  const safe = (src.match(/<SafeDeleteButton onDelete=\{remove\}/g) ?? []).length;
  assert.equal((src.match(/legacyNoType/g) ?? []).length, 1, 'only the step button keeps main\'s no-type markup when off');
  assert.equal(deletes, 3);
  assert.equal(safe, deletes);
  assert.doesNotMatch(src, />Delete<\/button>/, 'no raw one-tap Delete buttons left');
  assert.equal((src.match(/return res\.ok;/g) ?? []).length >= 3, true);
});

test('flag-off buttons are the plain one-tap buttons, identical to main', () => {
  const c = readFileSync(new URL('../components/SafeDeleteButton.tsx', import.meta.url), 'utf8');
  assert.match(c, /SAFE_DELETE_ON = isSafeDeleteEnabled\(process\.env\.NEXT_PUBLIC_OF_SAFE_DELETE\)/);
  assert.match(c, /if \(!enabled\) \{\n\s+return legacyNoType\n\s+\? <button onClick=\{\(\) => \{ void onDelete\(\); \}\} style=\{style\}>Delete<\/button>\n\s+: <button type="button" onClick=\{\(\) => \{ void onDelete\(\); \}\} style=\{style\}>Delete<\/button>;/);
  const forms = readFileSync(new URL('../components/Forms.tsx', import.meta.url), 'utf8');
  assert.match(forms, /\.\.\.\(SAFE_DELETE_ON \? \{ flexWrap: 'wrap' as const, verticalAlign: 'top' \} : \{\}\)/, 'step wrapper style unchanged when off (empty spread)');
});

test('step is named as the screen shows it, not by raw step_order', () => {
  assert.equal(stepLabel(1, 'email'), 'Step 1: email');
  assert.equal(stepLabel(3, ' sms '), 'Step 3: sms');
  assert.equal(stepLabel(undefined, 'email'), 'Step: email');
  assert.equal(stepLabel(0, null), 'Step');
  const page = readFileSync(new URL('../app/workspace/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /Step \{i \+ 1\}: \{st\.channel\}/, 'the screen shows i+1');
  assert.match(page, /<StepOrderControl sequenceId=\{s\.id\} step=\{st\} position=\{i \+ 1\} \/>/);
  const forms = readFileSync(new URL('../components/Forms.tsx', import.meta.url), 'utf8');
  assert.match(forms, /name=\{stepLabel\(position, step\.channel\)\}/);
  assert.doesNotMatch(forms, /`Step \$\{step\.step_order\}`/);
});

test('the Delete button stays put while the question is open (no second-tap shift)', () => {
  const c = readFileSync(new URL('../components/SafeDeleteButton.tsx', import.meta.url), 'utf8');
  // Delete is rendered unconditionally in the on path, and the question is a separate element below it.
  assert.match(c, /<button ref=\{askRef\} type="button" aria-expanded=\{open\}/);
  assert.match(c, /\{open && \(\n\s+<span ref=\{groupRef\} role="group"/);
  assert.match(c, /if \(open\) keepRef\.current\?\.focus\(\{ preventScroll: true \}\); else setState/, 'tapping Delete again while open only moves focus to Keep it');
  assert.match(c, /onKeyDown=\{\(e\) => \{ if \(open && state === 'confirming' && e\.key === 'Escape'\)/, 'Escape works from the Delete button too');
  assert.match(c, /flex: '1 1 100%', width: 0, minWidth: '100%', maxWidth: '100%', display: 'block'/, 'question takes its own line without widening the row above it');
  assert.match(c, /keepRef\.current\?\.focus\(\{ preventScroll: true \}\);\n\s+wasConfirming/, 'opening the question does not scroll the page under a second tap');
  assert.doesNotMatch(c, /aria-haspopup/);
  assert.match(c, /aria-labelledby=\{questionId\}/);
});

// --- focus after delete, with a tiny fake DOM -------------------------------
function el(tag, { children = [] } = {}) {
  const n = { tagName: tag, children: [], parentElement: null, isConnected: true, attrs: {}, _focus: false,
    hasAttribute(k) { return k in this.attrs; }, setAttribute(k, v) { this.attrs[k] = v; },
    focus() { el.active = this; el.focusCalls = (el.focusCalls ?? 0) + 1; },
    get nextElementSibling() { const a = this.parentElement?.children ?? []; return a[a.indexOf(this) + 1] ?? null; },
    get previousElementSibling() { const a = this.parentElement?.children ?? []; return a[a.indexOf(this) - 1] ?? null; },
    querySelector(sel) { if (sel === 'main') return this.main ?? null; if (sel === '[role="status"]') { const f = (x) => { for (const c of x.children) { if (c.attrs.role === 'status') return c; const r = f(c); if (r) return r; } return null; }; return f(this); } const hit = (x) => ['A', 'BUTTON', 'INPUT', 'SELECT'].includes(x.tagName); const walk = (x) => { for (const c of x.children) { if (hit(c)) return c; const r = walk(c); if (r) return r; } return null; }; return walk(this); },
    querySelectorAll(sel) { const out = []; const walk = (x) => { for (const c of x.children) { if (/^H[1-4]$/.test(c.tagName)) out.push(c); walk(c); } }; walk(this); return out; },
    closest() { return null; } };
  for (const c of children) { c.parentElement = n; n.children.push(c); }
  return n;
}
const doc = { get activeElement() { return el.active; } };

test('focus target: next row, else previous row, else the heading above the list', () => {
  const b1 = el('BUTTON'), b2 = el('BUTTON'), b3 = el('BUTTON');
  const r1 = el('LI', { children: [b1] }), r2 = el('LI', { children: [b2] }), r3 = el('LI', { children: [b3] });
  const h = el('H3'); const ul = el('UL', { children: [r1, r2, r3] }); const box = el('DIV', { children: [h, ul] });
  assert.equal(pickFocusTarget(r2), b3, 'next row');
  assert.equal(pickFocusTarget(r3), b2, 'last row falls back to previous');
  const only = el('LI', { children: [el('BUTTON')] }); const ul2 = el('UL', { children: [only] }); const h2 = el('H2'); el('DIV', { children: [h2, ul2] });
  assert.equal(pickFocusTarget(only), h2, 'only row falls back to the heading');
  assert.equal(headingBefore(ul), h);
  assert.equal(pickFocusTarget(null), null);
});

// A list the way the pages build it: heading, then rows; each row has a control and a
// "Deleted." status line the Forms render once the DELETE succeeds.
function list(n, { withHeading = true } = {}) {
  const rows = [], controls = [], statuses = [];
  for (let i = 0; i < n; i++) {
    const c = el('BUTTON'); const st = el('SPAN'); st.attrs.role = 'status';
    controls.push(c); statuses.push(st);
    rows.push(el('LI', { children: [c, st] }));
  }
  const h = el('H3'); const ul = el('UL', { children: rows });
  const box = el('DIV', { children: withHeading ? [h, ul] : [ul] });
  const mainEl = el('MAIN', { children: [box] });
  const d = { get activeElement() { return el.active; }, querySelector(sel) { return sel === 'main' ? mainEl : null; } };
  return { rows, controls, statuses, h, ul, box, mainEl, doc: d };
}

for (const kind of ['board items', 'activities']) {
  test(`${kind}: refresh LEAVES the "Deleted." row on screen: focus still lands on a stable target, not <body>`, async () => {
    // middle row deleted, row never detaches (the case that failed 12/12 and 6/18)
    let L = list(3); el.active = null;
    let plan = focusPlan(L.rows[1]);
    let got = await focusAfterDelete(L.rows[1], plan, { doc: L.doc, settleMs: 120 });
    assert.equal(got, L.controls[2], 'next row first control');
    assert.equal(el.active, L.controls[2]);
    // last row: previous row
    L = list(3); el.active = null;
    got = await focusAfterDelete(L.rows[2], focusPlan(L.rows[2]), { doc: L.doc, settleMs: 120 });
    assert.equal(got, L.controls[1], 'previous row when there is no next row');
    // only row: the list heading
    L = list(1); el.active = null;
    got = await focusAfterDelete(L.rows[0], focusPlan(L.rows[0]), { doc: L.doc, settleMs: 120 });
    assert.equal(got, L.h, 'heading when no other row');
    assert.equal(L.h.attrs.tabindex, '-1', 'heading made focusable');
    // only row, no heading above: the live-region status in the stale row
    L = list(1, { withHeading: false }); el.active = null;
    got = await focusAfterDelete(L.rows[0], focusPlan(L.rows[0]), { doc: L.doc, settleMs: 120 });
    assert.equal(got, L.statuses[0], 'status line when no sibling and no heading');
    assert.equal(L.statuses[0].attrs.tabindex, '-1');
    assert.ok(el.active, 'focus is never left on <body>');
  });

  test(`${kind}: neighbours still showing "Deleted." are skipped as focus targets`, async () => {
  const L = list(4); el.active = null;
  L.statuses[0].textContent = 'Deleted.'; L.statuses[1].textContent = 'Could not delete item.';
  const plan = focusPlan(L.rows[2]);
  assert.equal(plan.sibling, L.controls[3], 'next live row');
  L.statuses[2].textContent = 'Step deleted.';
  assert.equal(focusPlan(L.rows[3]).sibling, L.controls[1], 'previous skips the "Step deleted." row; an error message is not a deleted row');
  L.statuses[1].textContent = 'Deleted.';
  assert.equal(focusPlan(L.rows[3]).sibling, null, 'every other row is deleted: no sibling, heading takes over');
});

test(`${kind}: row leaves after a normal refresh: focus lands on the same target, early`, async () => {
    const L = list(3); el.active = null;
    const plan = focusPlan(L.rows[0]);
    setTimeout(() => { L.rows[0].isConnected = false; }, 60);
    const t0 = Date.now();
    const got = await focusAfterDelete(L.rows[0], plan, { doc: L.doc, settleMs: 2000 });
    assert.equal(got, L.controls[1]);
    assert.ok(Date.now() - t0 < 500, 'does not wait out the settle window once the row is gone');
  });

  test(`${kind}: if the sibling and heading are gone too, falls back to the status line, then <main>`, async () => {
    let L = list(2); el.active = null;
    const plan = focusPlan(L.rows[0]);
    L.controls[1].isConnected = false; L.h.isConnected = false;
    assert.equal(await focusAfterDelete(L.rows[0], plan, { doc: L.doc, settleMs: 80 }), L.statuses[0]);
    L = list(2); el.active = null;
    const plan2 = focusPlan(L.rows[0]);
    L.controls[1].isConnected = false; L.h.isConnected = false; L.rows[0].isConnected = false;
    assert.equal(await focusAfterDelete(L.rows[0], plan2, { doc: L.doc, settleMs: 80 }), L.mainEl);
    assert.equal(await focusAfterDelete(null, plan2, { doc: L.doc }), null);
  });
}

test('Forms: all three Delete forms render their message as a live region when the flag is on, and unchanged when off', () => {
  const f = readFileSync(new URL('../components/Forms.tsx', import.meta.url), 'utf8');
  const lines = f.split('\n').filter((l) => l.includes("role: 'status' as const"));
  assert.equal(lines.length, 3, 'board item, sequence step, activity');
  assert.ok(lines.every((l) => l.includes('SAFE_DELETE_ON ? {')), 'only with the flag on');
  assert.equal(f.split("{msg && <span>{msg}</span>}").length - 1, 20, 'every other message span is untouched');
});

test('SafeDeleteButton runs the settle-then-focus helper after every successful delete', () => {
  const c = readFileSync(new URL('../components/SafeDeleteButton.tsx', import.meta.url), 'utf8');
  assert.match(c, /const plan = focusPlan\(row\);/);
  assert.match(c, /if \(ok\) void focusAfterDelete\(row, plan\);/);
  assert.doesNotMatch(c, /focusAfterRemoval/);
});
