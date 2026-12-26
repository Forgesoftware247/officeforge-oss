// Browser error reports: keep route, message, a short stack, and the version.
// Drop form fields and strip emails, phones, and secrets out of what remains.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  describeClientFault,
  sanitizeClientError,
  shouldLogClientError,
} from '../lib/client-error-report.mjs';
import { clientErrorsEnabled } from '../lib/client-errors.mjs';

const root = new URL('../', import.meta.url).pathname;
const read = (rel) => readFileSync(join(root, rel), 'utf8');

test('OF_CLIENT_ERRORS is off unless the value is on', () => {
  assert.equal(clientErrorsEnabled({}), false);
  assert.equal(clientErrorsEnabled({ OF_CLIENT_ERRORS: '' }), false);
  assert.equal(clientErrorsEnabled({ OF_CLIENT_ERRORS: 'off' }), false);
  assert.equal(clientErrorsEnabled({ OF_CLIENT_ERRORS: 'true' }), false);
  assert.equal(clientErrorsEnabled({ OF_CLIENT_ERRORS: '1' }), false);
  assert.equal(clientErrorsEnabled({ OF_CLIENT_ERRORS: 'on' }), true);
  assert.equal(clientErrorsEnabled({ OF_CLIENT_ERRORS: ' ON ' }), true);
});

test('form fields are dropped and emails, phones, and secrets are stripped', () => {
  const out = sanitizeClientError({
    route: '/search?q=pat@example.com',
    message: 'Save failed for pat@example.com phone (228) 555-0199. display_name: "Jane Smith"',
    stack: 'at ContactForm (components/Forms.tsx:120:18)\nBearer sk_live_abc\npostgres://officeforge:officeforge-dev-only@localhost/db',
    version: '0.1.0',
    notes: 'gate code 4491',
    email: 'pat@example.com',
    phone: '228-555-0199',
    display_name: 'Jane Smith',
    password: 'supersecret',
    company: { street: '1200 Beach Blvd' },
  });
  assert.deepEqual(Object.keys(out).sort(), ['message', 'route', 'stack', 'version']);
  assert.equal(out.route, '/search');
  assert.equal(out.version, '0.1.0');
  const dumped = JSON.stringify(out);
  assert.doesNotMatch(dumped, /pat@example\.com|555-0199|4491|Jane Smith|supersecret|Beach Blvd|sk_live|officeforge-dev|postgres:\/\//i);
  assert.match(out.message, /\[email\]/);
  assert.match(out.message, /\[phone\]/);
  assert.match(out.message, /\[redacted\]/);
  assert.match(out.stack, /ContactForm/);
  assert.match(out.stack, /\[redacted-url\]/);
  assert.match(out.stack, /Bearer \[redacted\]/);
});

test('a stringified form is redacted and a rejected object is not serialized', () => {
  const dumped = sanitizeClientError({
    route: '/workspace',
    message: '{"display_name":"Jane Smith","phone":"228-555-0199","notes":"dog in the yard","email":"pat@example.com"}',
    stack: '',
    version: '0.1.0',
  });
  assert.doesNotMatch(JSON.stringify(dumped), /Jane Smith|228-555-0199|dog in the yard|pat@example/);
  assert.match(dumped.message, /\[redacted\]/);

  const form = { display_name: 'Jane Smith', notes: 'dog in the yard', phone: '228-555-0199' };
  const fault = describeClientFault(form);
  assert.equal(fault.message, 'unhandled rejection');
  assert.equal(fault.stack, '');
  const reported = sanitizeClientError({ route: '/workspace', ...fault, version: '0.1.0' });
  assert.doesNotMatch(JSON.stringify(reported), /Jane Smith|dog in the yard|555-0199/);
  assert.equal(shouldLogClientError(reported), true);
});

test('the stack is trimmed and a frame line is kept', () => {
  const lines = Array.from({ length: 40 }, (_, i) => `at frame${i} (components/Forms.tsx:${i + 1}:1)`);
  const out = sanitizeClientError({
    route: '/pipeline',
    message: 'Could not save',
    stack: lines.join('\n'),
    version: '0.1.0',
  });
  assert.ok(out.stack.split('\n').length <= 12);
  assert.ok(out.stack.length <= 1200);
  assert.match(out.stack, /frame0/);
  assert.doesNotMatch(out.stack, /frame20/);
  assert.match(out.message, /Could not save/);
});

test('routes drop ids and query values; a bad version is unknown', () => {
  const token = 'ab'.repeat(32);
  const out = sanitizeClientError({
    route: `/contacts/bbbbbbbb-0000-4000-8000-000000000001?q=${token}&email=pat@example.com`,
    message: '',
    stack: '',
    version: '0.1.0; cat /etc/passwd',
  });
  assert.equal(out.route, '/contacts/[id]');
  assert.equal(out.version, 'unknown');
  assert.equal(out.message, 'unknown error');
  assert.equal(shouldLogClientError(out), false);
  assert.equal(sanitizeClientError({ route: `/visit/${token}` }).route, '/visit/[id]');
  assert.equal(sanitizeClientError({ route: 'https://evil.example/workspace' }).route, '/');
  assert.equal(sanitizeClientError(null).route, '/');
});

test('a photo payload and a long hex token do not survive', () => {
  const out = sanitizeClientError({
    route: '/workspace',
    message: `upload data:image/jpeg;base64,${'A'.repeat(80)} token ${'a'.repeat(40)}`,
    stack: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    version: '0.1.0',
  });
  assert.match(out.message, /\[blob\]/);
  assert.match(out.message, /\[token\]/);
  assert.doesNotMatch(out.message, /AAAA/);
  assert.equal(out.stack, '[token]');
  assert.doesNotMatch(JSON.stringify(out), /eyJ/);
});

test('the report route checks the flag before reading the body and only logs', () => {
  const src = read('app/api/client-errors/route.ts');
  const post = src.slice(src.indexOf('export async function POST'));
  const flagAt = post.indexOf('if (!clientErrorsEnabled())');
  const bodyAt = post.indexOf('await readBody');
  assert.ok(flagAt >= 0 && bodyAt > flagAt, 'flag is checked before the body is read');
  assert.match(src, /source: 'of\.client_error'/);
  assert.match(src, /status: 404/);
  assert.match(src, /status: 204/);
  assert.doesNotMatch(src, /\b(insert|update|delete)\b/i);
  assert.doesNotMatch(src, /withUser|withReadOnly|withTx|DATABASE_URL|stripe/i);

  const layout = read('app/layout.tsx');
  assert.match(layout, /clientErrorsEnabled\(\) \? <ClientErrorCapture/);
  const middleware = read('middleware.ts');
  assert.match(middleware, /\/api\/client-errors/);
});
