// Safe delete (UI/UX study 2026-12-02 Top 15 #10 "explicit status and safe
// defaults" and #6 "destructive actions away from primary", Q1 misclicks).
// Pure helpers, no React.
//
// NEXT_PUBLIC_OF_SAFE_DELETE=on (build-time, browser-side): a Delete button
// asks once, inline, before it calls the DELETE route. Unset = off: the
// button deletes on one tap exactly as before.

export function isSafeDeleteEnabled(value) {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'on' || v === '1' || v === 'true' || v === 'yes';
}

/** Plain question for the confirm line. `what` is a short noun such as
 *  "board item"; `name` is the record's title (trimmed to 60 chars). */
export function confirmQuestion(what, name) {
  const n = String(name ?? '').trim();
  const short = n.length > 60 ? `${n.slice(0, 57)}…` : n;
  return short ? `Delete ${what} “${short}”? This can't be undone.` : `Delete this ${what}? This can't be undone.`;
}

/** Tiny state machine: idle → confirming → deleting → idle/done. */
export function nextDeleteState(state, event) {
  switch (`${state}:${event}`) {
    case 'idle:ask': return 'confirming';
    case 'confirming:keep': return 'idle';
    case 'confirming:escape': return 'idle';
    case 'confirming:confirm': return 'deleting';
    case 'deleting:failed': return 'confirming';
    case 'deleting:done': return 'done';
    default: return state;
  }
}

// ---- focus after a delete (keyboard and screen-reader users) -------------
// DOM-only helpers; they take real elements and use standard methods only.

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** The list row (li or tr) a Delete button sits in, or null. */
export function rowOf(el) {
  return el && typeof el.closest === 'function' ? el.closest('li, tr') : null;
}

/** Nearest heading that comes before `el` in the page (previous siblings,
 *  then up a level), or null. */
export function headingBefore(el) {
  const isHeading = (n) => /^H[1-4]$/.test(n.tagName);
  for (let cur = el; cur && cur.parentElement && cur.tagName !== 'BODY'; cur = cur.parentElement) {
    for (let sib = cur.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (isHeading(sib)) return sib;
      const inner = sib.querySelectorAll ? sib.querySelectorAll('h1,h2,h3,h4') : [];
      if (inner.length) return inner[inner.length - 1];
    }
  }
  return null;
}

/** Where focus should go once `row` is gone: first control in the next row,
 *  else the previous row, else the heading above the list. Call BEFORE the
 *  delete. */
export function pickFocusTarget(row) {
  if (!row) return null;
  for (const sib of [row.nextElementSibling, row.previousElementSibling]) {
    if (sib && (sib.tagName === row.tagName)) {
      const c = sib.querySelector(FOCUSABLE);
      if (c) return c;
    }
  }
  return headingBefore(row.parentElement ?? row);
}

/** Everything focus might need after the delete, picked BEFORE it:
 *  `sibling` = first control of the next row, else the previous row;
 *  `heading` = the heading above the list. */
export function focusPlan(row) {
  if (!row) return { sibling: null, heading: null };
  // A neighbour the page still lists as "Deleted." (the refresh left it on screen) is not a stable place to land.
  const isGone = (r) => { const st = r.querySelector('[role="status"]'); return Boolean(st && /deleted\.?\s*$/i.test(String(st.textContent ?? ''))); };
  const walk = (start, step) => {
    for (let sib = start; sib; sib = sib[step]) {
      if (sib.tagName !== row.tagName || isGone(sib)) continue;
      const c = sib.querySelector(FOCUSABLE);
      if (c) return c;
    }
    return null;
  };
  const sibling = walk(row.nextElementSibling, 'nextElementSibling') ?? walk(row.previousElementSibling, 'previousElementSibling');
  return { sibling, heading: headingBefore(row.parentElement ?? row) };
}

function focusIt(el) {
  if (!el || !el.isConnected) return false;
  // headings, status lines and <main> are not focusable by default
  if (!/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  return true;
}

/** After a successful delete, give the page up to `settleMs` to drop the row
 *  (a refresh usually does, in ~150 ms), then move focus to a STABLE place
 *  whether or not the row left: the next/previous row's first control, else
 *  the list heading, else the row's own live-region status ("Deleted."),
 *  else <main>. The old rule waited for the row to leave and gave up, which
 *  dropped focus to <body> whenever the refresh left the row on screen.
 *  Resolves to the element that took focus, or null. */
export function focusAfterDelete(row, plan, { settleMs = 500, doc = globalThis.document } = {}) {
  return new Promise((resolve) => {
    if (!row || !doc) return resolve(null);
    const start = Date.now();
    const finish = () => {
      const status = row.isConnected && typeof row.querySelector === 'function' ? row.querySelector('[role="status"]') : null;
      const main = typeof doc.querySelector === 'function' ? doc.querySelector('main') : null;
      for (const c of [plan?.sibling, plan?.heading, status, main]) {
        if (focusIt(c)) return resolve(c);
      }
      resolve(null);
    };
    const tick = () => {
      if (!row.isConnected || Date.now() - start >= settleMs) return finish();
      setTimeout(tick, 40);
    };
    tick();
  });
}

/** Question text for a step as the screen shows it: "Step 2: email". */
export function stepLabel(position, channel) {
  const n = Number.isInteger(position) && position > 0 ? `Step ${position}` : 'Step';
  const c = String(channel ?? '').trim();
  return c ? `${n}: ${c}` : n;
}
