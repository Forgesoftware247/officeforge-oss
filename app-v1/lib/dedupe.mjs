// Possible-duplicate contacts. Pure and dependency-free (tests/dedupe.test.mjs).
// Read-only: it only groups rows; nothing is merged or deleted.
//
// Two contacts are linked when they share any of:
//   - email (trimmed, lowercased; Gmail dots and +tags ignored for gmail.com)
//   - phone (last 10 digits, needs at least 7 digits)
//   - name (lowercased, punctuation and extra spaces removed)
// Links are transitive (union-find), so A~B by email and B~C by phone form
// one group of three. Each group lists every reason found.

export function emailKey(raw) {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return null;
  let local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.split('+')[0].replace(/\./g, '');
    return `${local}@gmail.com`;
  }
  return `${local}@${domain}`;
}

export function phoneKey(raw) {
  if (typeof raw !== 'string') return null;
  // "ext. 22", "extension 22", and "x22" are the same line, not a different number.
  const withoutExt = raw.replace(/(?:ext\.?|extension|x)\s*\d+\s*$/i, '');
  const d = withoutExt.replace(/\D/g, '');
  if (d.length < 7) return null;
  return d.slice(-10);
}

export function nameKey(raw) {
  if (typeof raw !== 'string') return null;
  const n = raw.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return n.length >= 3 ? n : null;
}

const REASONS = [
  ['email', 'Same email', (c) => emailKey(c.email)],
  ['phone', 'Same phone', (c) => phoneKey(c.phone)],
  ['name', 'Same name', (c) => nameKey(c.display_name)],
];

export function findDuplicateGroups(contacts) {
  const parent = contacts.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const pairReasons = new Map(); // root-independent: index -> Set(reason)
  for (const [, label, keyOf] of REASONS) {
    const seen = new Map();
    contacts.forEach((c, i) => {
      const k = keyOf(c);
      if (!k) return;
      if (seen.has(k)) {
        const j = seen.get(k);
        union(j, i);
        for (const x of [i, j]) {
          if (!pairReasons.has(x)) pairReasons.set(x, new Set());
          pairReasons.get(x).add(label);
        }
      } else seen.set(k, i);
    });
  }
  const groups = new Map();
  contacts.forEach((c, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  });
  const out = [];
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    const reasons = new Set();
    for (const i of idx) for (const r of pairReasons.get(i) ?? []) reasons.add(r);
    const members = idx.map((i) => contacts[i]);
    // Strongest evidence first: email, then phone, then name only.
    const order = ['Same email', 'Same phone', 'Same name'];
    const sortedReasons = order.filter((r) => reasons.has(r));
    out.push({ reasons: sortedReasons, nameOnly: sortedReasons.length === 1 && sortedReasons[0] === 'Same name', members });
  }
  out.sort((a, b) => Number(a.nameOnly) - Number(b.nameOnly) || b.members.length - a.members.length);
  return out;
}
