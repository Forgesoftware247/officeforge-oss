import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailKey, phoneKey, nameKey, findDuplicateGroups } from '../lib/dedupe.mjs';

test('email key: trims, lowercases, folds Gmail dots and +tags', () => {
  assert.equal(emailKey('  Avery@Example.com '), 'avery@example.com');
  assert.equal(emailKey('a.very+leads@gmail.com'), 'avery@gmail.com');
  assert.equal(emailKey('a.very@example.com'), 'a.very@example.com');
  assert.equal(emailKey('nope'), null);
  assert.equal(emailKey(null), null);
});

test('phone key: any format, last 10 digits, ignores short numbers', () => {
  assert.equal(phoneKey('(601) 555-0101'), phoneKey('+1 601.555.0101'));
  assert.equal(phoneKey('555-0101'), '5550101');
  assert.equal(phoneKey('12345'), null);
});

test('phone key ignores a trailing extension so the same line still matches', () => {
  assert.equal(phoneKey('(601) 555-0101 ext. 22'), phoneKey('+1 (601) 555-0101'));
  assert.equal(phoneKey('6015550101x22'), phoneKey('601-555-0101'));
  assert.equal(phoneKey('555-0101 extension 4'), '5550101');
  assert.equal(phoneKey('(601) 555-0101 EXT 9'), phoneKey('601.555.0101'));
});

test('name key: case, punctuation, accents, spacing', () => {
  assert.equal(nameKey("  Renée  O'Brien "), 'renee o brien');
  assert.equal(nameKey("RENEE O'BRIEN"), 'renee o brien');
  assert.equal(nameKey('Jordan   HALE'), 'jordan hale');
  assert.equal(nameKey('Al'), null);
});

test('groups transitively and keeps every reason', () => {
  const rows = [
    { id: 'a', display_name: 'Avery Brooks', email: 'avery@example.com', phone: null },
    { id: 'b', display_name: 'A. Brooks', email: 'AVERY@example.com', phone: '601-555-0101' },
    { id: 'c', display_name: 'Brooks Office', email: null, phone: '(601) 555 0101' },
    { id: 'd', display_name: 'Someone Else', email: 'else@example.com', phone: '601-555-9999' },
  ];
  const groups = findDuplicateGroups(rows);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].members.map((m) => m.id), ['a', 'b', 'c']);
  assert.deepEqual(groups[0].reasons, ['Same email', 'Same phone']);
  assert.equal(groups[0].nameOnly, false);
});

test('name-only matches are flagged and sorted last', () => {
  const rows = [
    { id: '1', display_name: 'Jordan Hale', email: null, phone: null },
    { id: '2', display_name: 'jordan hale', email: null, phone: null },
    { id: '3', display_name: 'X One', email: 'x@example.com', phone: null },
    { id: '4', display_name: 'X Two', email: 'x@example.com', phone: null },
  ];
  const groups = findDuplicateGroups(rows);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].nameOnly, false);
  assert.equal(groups[1].nameOnly, true);
});

test('no duplicates → no groups', () => {
  assert.deepEqual(findDuplicateGroups([{ id: '1', display_name: 'Solo', email: null, phone: null }]), []);
  assert.deepEqual(findDuplicateGroups([]), []);
});
