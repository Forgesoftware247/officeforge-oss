import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuery, likePattern, phoneDigits, storedPhoneMatchesQuery, isTypingTarget, MAX_QUERY } from '../lib/search-query.mjs';

test('normalizes whitespace and caps length', () => {
  assert.equal(normalizeQuery('  Magnolia   Ridge '), 'Magnolia Ridge');
  assert.equal(normalizeQuery('x'.repeat(500)).length, MAX_QUERY);
  assert.equal(normalizeQuery(undefined), '');
  assert.equal(normalizeQuery(['a']), '');
});

test('escapes LIKE wildcards so they match literally', () => {
  assert.equal(likePattern('50%'), '%50\\%%');
  assert.equal(likePattern('a_b'), '%a\\_b%');
  assert.equal(likePattern('c:\\x'), '%c:\\\\x%');
  assert.equal(likePattern('Ridge'), '%Ridge%');
});

test('phone digits only for phone-like queries', () => {
  assert.equal(phoneDigits('(555) 010-1001'), '5550101001');
  assert.equal(phoneDigits('555 0101'), '5550101');
  assert.equal(phoneDigits('1001'), '1001');
  assert.equal(phoneDigits('555-0101 ext. 4'), '55501014');
  assert.equal(phoneDigits('12'), null);
  assert.equal(phoneDigits('Unit 4B 101'), null);
  assert.equal(phoneDigits('Riverbend'), null);
});

test('a phone query with an extension still matches the number without one', () => {
  assert.equal(storedPhoneMatchesQuery('(601) 555-0101', '601-555-0101 ext. 9'), true);
  assert.equal(storedPhoneMatchesQuery('(601) 555-0101', '601.555.0101'), true);
  assert.equal(storedPhoneMatchesQuery('6015550101x9', '(601) 555-0101'), true);
  assert.equal(storedPhoneMatchesQuery('555-0101', 'Unit 4B'), false);
  assert.equal(storedPhoneMatchesQuery(null, '5550101'), false);
  assert.equal(storedPhoneMatchesQuery('(601) 555-0101', '999'), false);
});

test('global "/" shortcut never steals keys from fields', () => {
  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTypingTarget({ tagName: 'textarea' }), true);
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'BODY' }), false);
  assert.equal(isTypingTarget(null), false);
});
