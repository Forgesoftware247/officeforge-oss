// Shared contact and company helpers. Lives here, not in a route file —
// Next.js route files may only export route handlers.
//
// Until this pass, contacts and companies were create-and-list only:
// no GET-by-id, no PATCH, no record page. These helpers are the single
// source for write validation and for the record payload (the contact or
// company plus its deals, tickets, enrollments, and activities) so the
// API and the detail pages cannot drift.
//
// Email is optional. A blank or omitted value clears/leaves the field;
// a non-empty value must look like an email (same EMAIL_RE as intake).
// Stored contact emails are trimmed, not lowercased — lowercase is the
// intake dedup key only (lib/marketing.ts normalizeEmail).
// Attribution columns stay last-touch from form submissions and are
// not writable here. Nothing in this module sends email or SMS.
import { q, qOne } from './db';
import { rejectNul } from './text-field.mjs';
import { EMAIL_RE } from './marketing';
import { DEAL_SELECT } from './deals';
import { TICKET_SELECT } from './tickets';
import { ENROLLMENT_SELECT } from './sequences';
import { ACTIVITY_SELECT } from './activities';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FieldResult<T> = { ok: true; value: T } | { ok: false; error: string };

function requireObject(body: unknown): FieldResult<Record<string, unknown>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'JSON object required' };
  }
  return { ok: true, value: body as Record<string, unknown> };
}

export function parseOptionalText(raw: unknown, label: string): FieldResult<string | null> {
  const nul = rejectNul(raw, label);
  if (nul) return nul;
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: `${label} must be text` };
  const t = raw.trim();
  return { ok: true, value: t === '' ? null : t };
}

export function parseRequiredName(raw: unknown, label: string): FieldResult<string> {
  const nul = rejectNul(raw, label);
  if (nul) return nul;
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: `${label} required` };
  }
  return { ok: true, value: raw.trim() };
}

export function parseOptionalEmail(raw: unknown): FieldResult<string | null> {
  const text = parseOptionalText(raw, 'email');
  if (!text.ok) return text;
  if (text.value === null) return text;
  if (!EMAIL_RE.test(text.value)) return { ok: false, error: 'email is not a valid address' };
  return { ok: true, value: text.value };
}

export function parseOptionalUuid(raw: unknown, label: string): FieldResult<string | null> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    return { ok: false, error: `${label} malformed` };
  }
  return { ok: true, value: raw };
}

export type ContactFields = {
  display_name: string;
  email: string | null;
  phone: string | null;
  company_id: string | null;
};

export type CompanyFields = {
  name: string;
  phone: string | null;
  website: string | null;
};

export function validateContactCreate(body: Record<string, unknown>): FieldResult<ContactFields> {
  const obj = requireObject(body);
  if (!obj.ok) return obj;
  body = obj.value;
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

export function validateContactPatch(
  existing: ContactFields,
  body: Record<string, unknown>,
): FieldResult<ContactFields> {
  const obj = requireObject(body);
  if (!obj.ok) return obj;
  body = obj.value;
  const name = 'display_name' in body
    ? parseRequiredName(body.display_name, 'display_name')
    : { ok: true as const, value: existing.display_name };
  if (!name.ok) return name;
  const email = 'email' in body ? parseOptionalEmail(body.email) : { ok: true as const, value: existing.email };
  if (!email.ok) return email;
  const phone = 'phone' in body ? parseOptionalText(body.phone, 'phone') : { ok: true as const, value: existing.phone };
  if (!phone.ok) return phone;
  const company = 'company_id' in body
    ? parseOptionalUuid(body.company_id, 'company_id')
    : { ok: true as const, value: existing.company_id };
  if (!company.ok) return company;
  return {
    ok: true,
    value: { display_name: name.value, email: email.value, phone: phone.value, company_id: company.value },
  };
}

export function validateCompanyCreate(body: Record<string, unknown>): FieldResult<CompanyFields> {
  const obj = requireObject(body);
  if (!obj.ok) return obj;
  body = obj.value;
  const name = parseRequiredName(body.name, 'name');
  if (!name.ok) return name;
  const phone = parseOptionalText(body.phone, 'phone');
  if (!phone.ok) return phone;
  const website = parseOptionalText(body.website, 'website');
  if (!website.ok) return website;
  return { ok: true, value: { name: name.value, phone: phone.value, website: website.value } };
}

export function validateCompanyPatch(
  existing: CompanyFields,
  body: Record<string, unknown>,
): FieldResult<CompanyFields> {
  const obj = requireObject(body);
  if (!obj.ok) return obj;
  body = obj.value;
  const name = 'name' in body ? parseRequiredName(body.name, 'name') : { ok: true as const, value: existing.name };
  if (!name.ok) return name;
  const phone = 'phone' in body ? parseOptionalText(body.phone, 'phone') : { ok: true as const, value: existing.phone };
  if (!phone.ok) return phone;
  const website = 'website' in body
    ? parseOptionalText(body.website, 'website')
    : { ok: true as const, value: existing.website };
  if (!website.ok) return website;
  return { ok: true, value: { name: name.value, phone: phone.value, website: website.value } };
}

export const CONTACT_SELECT = `SELECT c.id, c.display_name, c.email, c.phone, c.company_id, c.created_at,
  c.attribution_campaign_id, c.attribution_source_key,
  co.name AS company_name, ca.name AS attribution_campaign_name
  FROM contacts c
  LEFT JOIN companies co ON co.id = c.company_id
  LEFT JOIN campaigns ca ON ca.id = c.attribution_campaign_id`;

export const COMPANY_SELECT = `SELECT id, name, phone, website, created_at FROM companies`;

export type ContactRow = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  company_id: string | null;
  created_at: unknown;
  attribution_campaign_id: string | null;
  attribution_source_key: string | null;
  company_name: string | null;
  attribution_campaign_name: string | null;
};

export type CompanyRow = {
  id: string;
  name: string;
  phone: string | null;
  website: string | null;
  created_at: unknown;
};

export type ContactRecord = {
  contact: ContactRow;
  deals: Record<string, unknown>[];
  tickets: Record<string, unknown>[];
  enrollments: Record<string, unknown>[];
  activities: Record<string, unknown>[];
};

export type CompanyRecord = {
  company: CompanyRow;
  contacts: ContactRow[];
  deals: Record<string, unknown>[];
  tickets: Record<string, unknown>[];
  enrollments: Record<string, unknown>[];
  activities: Record<string, unknown>[];
};

// A contact's timeline includes activities hung directly on the contact
// plus those hung on the contact's deals or tickets, so a note logged
// only against a deal still shows up on the customer record.
const CONTACT_ACTIVITY_WHERE = `WHERE a.contact_id = $1
   OR a.deal_id IN (SELECT id FROM deals WHERE contact_id = $1)
   OR a.ticket_id IN (SELECT id FROM tickets WHERE contact_id = $1)`;

const COMPANY_ACTIVITY_WHERE = `WHERE a.company_id = $1
   OR a.contact_id IN (SELECT id FROM contacts WHERE company_id = $1)
   OR a.deal_id IN (SELECT id FROM deals WHERE company_id = $1)
   OR a.ticket_id IN (SELECT id FROM tickets WHERE company_id = $1)`;

export async function getContactRecord(id: string): Promise<ContactRecord | null> {
  const contact = await qOne<ContactRow>(`${CONTACT_SELECT} WHERE c.id = $1`, [id]);
  if (!contact) return null;
  const [deals, tickets, enrollments, activities] = await Promise.all([
    q(`${DEAL_SELECT} WHERE d.contact_id = $1 ORDER BY d.created_at ASC`, [id]),
    q(`${TICKET_SELECT} WHERE t.contact_id = $1 ORDER BY t.created_at ASC`, [id]),
    q(`${ENROLLMENT_SELECT} WHERE en.contact_id = $1 ORDER BY en.created_at ASC`, [id]),
    q(`${ACTIVITY_SELECT} ${CONTACT_ACTIVITY_WHERE} ORDER BY a.created_at DESC, a.id DESC`, [id]),
  ]);
  return { contact, deals, tickets, enrollments, activities };
}

export async function getCompanyRecord(id: string): Promise<CompanyRecord | null> {
  const company = await qOne<CompanyRow>(`${COMPANY_SELECT} WHERE id = $1`, [id]);
  if (!company) return null;
  const [contacts, deals, tickets, enrollments, activities] = await Promise.all([
    q<ContactRow>(`${CONTACT_SELECT} WHERE c.company_id = $1 ORDER BY c.created_at ASC`, [id]),
    q(`${DEAL_SELECT} WHERE d.company_id = $1 ORDER BY d.created_at ASC`, [id]),
    q(`${TICKET_SELECT} WHERE t.company_id = $1 ORDER BY t.created_at ASC`, [id]),
    q(
      `${ENROLLMENT_SELECT} WHERE en.contact_id IN (SELECT id FROM contacts WHERE company_id = $1)
       ORDER BY en.created_at ASC`,
      [id],
    ),
    q(`${ACTIVITY_SELECT} ${COMPANY_ACTIVITY_WHERE} ORDER BY a.created_at DESC, a.id DESC`, [id]),
  ]);
  return { company, contacts, deals, tickets, enrollments, activities };
}
