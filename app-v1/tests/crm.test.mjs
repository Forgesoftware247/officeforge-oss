import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rejectNul } from '../lib/text-field.mjs';

// crm.ts is TypeScript and imports the data layer, so the tests
// re-implement the same pure validation rules rather than loading the
// TS module (no tsx in deps; same approach as activities.test.mjs and
// webhooks.test.mjs). Keep this file in lockstep with lib/crm.ts.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COMPANY = 'aaaaaaaa-0000-4000-8000-000000000001';

function parseOptionalText(raw, label) {
  const nul = rejectNul(raw, label);
  if (nul) return nul;
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: `${label} must be text` };
  const t = raw.trim();
  return { ok: true, value: t === '' ? null : t };
}
function parseRequiredName(raw, label) {
  const nul = rejectNul(raw, label);
  if (nul) return nul;
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: `${label} required` };
  return { ok: true, value: raw.trim() };
}
function parseOptionalEmail(raw) {
  const text = parseOptionalText(raw, 'email');
  if (!text.ok) return text;
  if (text.value === null) return text;
  if (!EMAIL_RE.test(text.value)) return { ok: false, error: 'email is not a valid address' };
  return { ok: true, value: text.value };
}
function parseOptionalUuid(raw, label) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    return { ok: false, error: `${label} malformed` };
  }
  return { ok: true, value: raw };
}
function validateContactCreate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'JSON object required' };
  const name = parseRequiredName(body.display_name, 'display_name');
  if (!name.ok) return name;
  const email = parseOptionalEmail(body.email);
  if (!email.ok) return email;
  const phone = parseOptionalText(body.phone, 'phone');
  if (!phone.ok) return phone;
  const company = parseOptionalUuid(body.company_id, 'company_id');
  if (!company.ok) return company;
  return {
    ok: true,
    value: { display_name: name.value, email: email.value, phone: phone.value, company_id: company.value },
  };
}
function validateContactPatch(existing, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'JSON object required' };
  const name = 'display_name' in body
    ? parseRequiredName(body.display_name, 'display_name')
    : { ok: true, value: existing.display_name };
  if (!name.ok) return name;
  const email = 'email' in body ? parseOptionalEmail(body.email) : { ok: true, value: existing.email };
  if (!email.ok) return email;
  const phone = 'phone' in body ? parseOptionalText(body.phone, 'phone') : { ok: true, value: existing.phone };
  if (!phone.ok) return phone;
  const company = 'company_id' in body
    ? parseOptionalUuid(body.company_id, 'company_id')
    : { ok: true, value: existing.company_id };
  if (!company.ok) return company;
  return {
    ok: true,
    value: { display_name: name.value, email: email.value, phone: phone.value, company_id: company.value },
  };
}
function validateCompanyCreate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'JSON object required' };
  const name = parseRequiredName(body.name, 'name');
  if (!name.ok) return name;
  const phone = parseOptionalText(body.phone, 'phone');
  if (!phone.ok) return phone;
  const website = parseOptionalText(body.website, 'website');
  if (!website.ok) return website;
  return { ok: true, value: { name: name.value, phone: phone.value, website: website.value } };
}
function validateCompanyPatch(existing, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'JSON object required' };
  const name = 'name' in body ? parseRequiredName(body.name, 'name') : { ok: true, value: existing.name };
  if (!name.ok) return name;
  const phone = 'phone' in body ? parseOptionalText(body.phone, 'phone') : { ok: true, value: existing.phone };
  if (!phone.ok) return phone;
  const website = 'website' in body
    ? parseOptionalText(body.website, 'website')
    : { ok: true, value: existing.website };
  if (!website.ok) return website;
  return { ok: true, value: { name: name.value, phone: phone.value, website: website.value } };
}

const existingContact = {
  display_name: 'Test Office One',
  email: 'one@example.com',
  phone: '555-010-1001',
  company_id: COMPANY,
};
const existingCompany = {
  name: 'Gulf Coast Test Co',
  phone: '555-010-1000',
  website: 'https://example.com',
};

describe('contact create validation', () => {
  it('requires a display name', () => {
    const r = validateContactCreate({ email: 'a@example.com' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'display_name required');
  });
  it('trims the name and accepts a missing email and company', () => {
    const r = validateContactCreate({ display_name: '  Jane  ' });
    assert.equal(r.ok, true);
    assert.equal(r.value.display_name, 'Jane');
    assert.equal(r.value.email, null);
    assert.equal(r.value.phone, null);
    assert.equal(r.value.company_id, null);
  });
  it('rejects a non-email string and a non-text phone', () => {
    const badEmail = validateContactCreate({ display_name: 'Jane', email: 'not-an-email' });
    assert.equal(badEmail.ok, false);
    assert.equal(badEmail.error, 'email is not a valid address');
    const badPhone = validateContactCreate({ display_name: 'Jane', phone: 5550101001 });
    assert.equal(badPhone.ok, false);
    assert.equal(badPhone.error, 'phone must be text');
  });
  it('rejects a malformed company id and accepts a well-formed one', () => {
    const bad = validateContactCreate({ display_name: 'Jane', company_id: 'nope' });
    assert.equal(bad.ok, false);
    assert.equal(bad.error, 'company_id malformed');
    const ok = validateContactCreate({
      display_name: 'Jane', email: ' jane@example.com ', company_id: COMPANY,
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.email, 'jane@example.com');
    assert.equal(ok.value.company_id, COMPANY);
  });
  it('rejects a null body and a name containing a null byte', () => {
    assert.equal(validateContactCreate(null).ok, false);
    assert.equal(validateContactCreate([]).error, 'JSON object required');
    const nul = validateContactCreate({ display_name: 'Ada\0Lovelace' });
    assert.equal(nul.ok, false);
    assert.match(nul.error, /unsupported character/);
  });
});

describe('contact patch validation', () => {
  it('keeps omitted fields and can clear email, phone, and company', () => {
    const kept = validateContactPatch(existingContact, { display_name: 'Renamed' });
    assert.equal(kept.ok, true);
    assert.equal(kept.value.display_name, 'Renamed');
    assert.equal(kept.value.email, 'one@example.com');
    assert.equal(kept.value.company_id, COMPANY);
    const cleared = validateContactPatch(existingContact, { email: '', phone: null, company_id: null });
    assert.equal(cleared.ok, true);
    assert.equal(cleared.value.display_name, 'Test Office One');
    assert.equal(cleared.value.email, null);
    assert.equal(cleared.value.phone, null);
    assert.equal(cleared.value.company_id, null);
  });
  it('refuses to blank the display name', () => {
    const r = validateContactPatch(existingContact, { display_name: '   ' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'display_name required');
  });
  it('rejects a bad email on patch', () => {
    const r = validateContactPatch(existingContact, { email: 'nope' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'email is not a valid address');
  });
});

describe('company write validation', () => {
  it('requires a name on create and trims optional fields', () => {
    assert.equal(validateCompanyCreate({}).ok, false);
    const r = validateCompanyCreate({ name: '  Acme  ', phone: '  555  ', website: '  https://acme.test  ' });
    assert.equal(r.ok, true);
    assert.deepEqual(r.value, { name: 'Acme', phone: '555', website: 'https://acme.test' });
  });
  it('can clear phone and website on patch without touching the name', () => {
    const r = validateCompanyPatch(existingCompany, { phone: '', website: null });
    assert.equal(r.ok, true);
    assert.equal(r.value.name, 'Gulf Coast Test Co');
    assert.equal(r.value.phone, null);
    assert.equal(r.value.website, null);
  });
  it('refuses a blank name and a non-text website', () => {
    const blank = validateCompanyPatch(existingCompany, { name: '' });
    assert.equal(blank.ok, false);
    assert.equal(blank.error, 'name required');
    const bad = validateCompanyCreate({ name: 'Acme', website: 1 });
    assert.equal(bad.ok, false);
    assert.equal(bad.error, 'website must be text');
  });
});
