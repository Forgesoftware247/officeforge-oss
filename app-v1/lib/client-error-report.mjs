// Sanitize a browser error before it is logged.
// Keeps route, message, a short stack, and the app version.
// Drops every other field, and strips emails, phones, secrets, and form-shaped text
// out of the fields that remain. A non-string message is not serialized: that is
// how a rejected form object would otherwise land in the log.

const MAX_MESSAGE = 300;
const MAX_STACK = 1200;
const MAX_STACK_LINES = 12;
const MAX_INPUT = 8000;

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_SEGMENT = /^[A-Za-z0-9_-]{20,}$/;
const VERSION = /^\d+\.\d+\.\d+$/;

const FORM_KEYS = [
  'email', 'e-mail', 'phone', 'password', 'passwd', 'secret', 'token',
  'notes', 'note', 'street', 'address', 'displayName', 'display_name',
  'customer_name', 'customerName', 'name', 'body', 'description', 'title',
  'website', 'lost_reason', 'lostReason', 'company', 'company_name', 'companyName',
  'amount', 'template',
].join('|');

const DATA_URL = /\bdata:[^\s,]{0,40};base64,[A-Za-z0-9+/=]{8,}/gi;
const URL_WITH_USER = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]*:[^\s/@]*@[^\s]+/gi;
const PG_URL = /\bpostgres(?:ql)?:\/\/\S+/gi;
const BEARER = /\bBearer\s+\S+/gi;
const QUERY = /[?#][^\s)]*/g;
const JSON_FIELD = new RegExp(`"(?:${FORM_KEYS})"\\s*:\\s*"(?:\\\\.|[^"\\\\])*"`, 'gi');
const ASSIGNED_FIELD = new RegExp(`\\b(?:${FORM_KEYS})\\b\\s*[:=]\\s*(?:"[^"]*"|'[^']*'|\\S+)`, 'gi');
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?:\+?1[\s.-]*)?(?:\(\d{3}\)|\d{3})[\s.-]*\d{3}[\s.-]*\d{4}\b/g;
const HEX_TOKEN = /\b[0-9a-f]{32,}\b/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g;

function redact(text) {
  return text
    .replace(DATA_URL, '[blob]')
    .replace(PG_URL, '[redacted-url]')
    .replace(URL_WITH_USER, '[redacted-url]')
    .replace(BEARER, 'Bearer [redacted]')
    .replace(JWT, '[token]')
    .replace(QUERY, '')
    .replace(JSON_FIELD, '"[redacted]":"[redacted]"')
    .replace(ASSIGNED_FIELD, '[redacted]')
    .replace(EMAIL, '[email]')
    .replace(PHONE, '[phone]')
    .replace(HEX_TOKEN, '[token]');
}

function asString(value) {
  return typeof value === 'string' ? value.slice(0, MAX_INPUT) : '';
}

export function sanitizeRoute(value) {
  const raw = asString(value).trim();
  if (!raw.startsWith('/')) return '/';
  let url;
  try { url = new URL(raw, 'http://local'); } catch { return '/'; }
  const segments = url.pathname.split('/').map((seg) => (
    UUID_SEGMENT.test(seg) || TOKEN_SEGMENT.test(seg) ? '[id]' : seg
  ));
  const path = segments.join('/');
  if (path !== '/' && !/^\/(?:[A-Za-z0-9_-]+|\[id\])(?:\/(?:[A-Za-z0-9_-]+|\[id\]))*$/.test(path)) return '/';
  // Query strings can carry a search, an email, or a phone. Keep the path only.
  return path.slice(0, 180);
}

export function sanitizeVersion(value) {
  const v = asString(value).trim();
  return VERSION.test(v) ? v : 'unknown';
}

export function sanitizeMessage(value) {
  const text = redact(asString(value)).replace(/\s+/g, ' ').trim();
  return (text || 'unknown error').slice(0, MAX_MESSAGE);
}

export function sanitizeStack(value) {
  const text = redact(asString(value)).replace(/[ \t]+\n/g, '\n').trim();
  if (!text) return '';
  return text.split('\n').slice(0, MAX_STACK_LINES).join('\n').slice(0, MAX_STACK);
}

/** Copies only route, message, stack, and version. Every other field is ignored. */
export function sanitizeClientError(input) {
  const obj = input && typeof input === 'object' ? input : {};
  return {
    route: sanitizeRoute(obj.route),
    message: sanitizeMessage(obj.message),
    stack: sanitizeStack(obj.stack),
    version: sanitizeVersion(obj.version),
  };
}

/** An Error or a string is reported. Anything else (a form object, a response body) is not. */
export function describeClientFault(value) {
  if (value instanceof Error) return { message: value.message, stack: value.stack ?? '' };
  if (typeof value === 'string') return { message: value, stack: '' };
  return { message: 'unhandled rejection', stack: '' };
}

export function shouldLogClientError(payload) {
  return payload.message !== 'unknown error' || payload.stack.length > 0;
}
