// Pure helpers for global search, unit-tested in tests/search-query.test.mjs.
export const MIN_QUERY = 2;
export const MAX_QUERY = 80;

// Normalize user input: trim, collapse whitespace, cap length.
export function normalizeQuery(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
}

// ILIKE pattern with LIKE wildcards escaped, so "50%" or "a_b" match
// literally (the SQL uses ESCAPE '\').
export function likePattern(q) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// Phone search: "555 0101", "(555) 010-1001" and "5550101" should all find
// the same number. Only used when the query has at least 3 digits and is
// mostly digits/punctuation, so a name like "Unit 4B" does not trigger it.
export function phoneDigits(q) {
  const digits = q.replace(/\D/g, '');
  if (digits.length < 3) return null;
  if (/[a-z]/i.test(q.replace(/ext\.?/i, ''))) return null;
  return digits;
}

// True when a stored phone and a search box should be treated as the same
// number. Either side may carry extra digits (a country code, or an
// extension the other side does not have). The SQL in lib/search.ts uses
// the same two comparisons; keep them together.
export function storedPhoneMatchesQuery(stored, query) {
  const qDigits = phoneDigits(query);
  if (!qDigits) return false;
  const storedDigits = String(stored ?? '').replace(/\D/g, '');
  if (!storedDigits) return false;
  if (storedDigits.includes(qDigits)) return true;
  return storedDigits.length >= 7 && qDigits.includes(storedDigits);
}

// True when a keystroke should go to a field, not to a global shortcut.
export function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}
