// Server store for done toggles and notes. Uses a private Vercel Blob
// when BLOB_READ_WRITE_TOKEN is set. Never imports lib/db and never
// touches Field Oak's database.
import { EDGE_CONFIG_ID, mergeOverlays, parseOverlay } from './my-tasks.mjs';
import { isDemoGateBypassed } from './demo-gate-flag.mjs';

export const BLOB_PATHNAME = 'my-tasks-state.json';
export const STATE_VERSION = 1;

export function blobToken() {
  return (process.env.BLOB_READ_WRITE_TOKEN || '').trim() || null;
}

export function readToken() {
  return (process.env.MY_TASKS_READ_TOKEN || '').trim() || null;
}

export function demoPasswordSet() {
  return Boolean((process.env.OFFICE_DEMO_PASSWORD || '').trim());
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export function authorizeStateRequest(req) {
  if (isDemoGateBypassed()) return { ok: true, via: 'demo-bypass' };
  const token = readToken();
  const header = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
    || (req.headers.get('x-my-tasks-token') || '').trim();
  if (token && header && timingSafeEqual(header, token)) return { ok: true, via: 'token' };
  if (demoPasswordSet()) return { ok: true, via: 'demo-cookie' };
  const env = process.env.VERCEL_ENV || '';
  if (env === 'preview' || env === 'production') {
    return {
      ok: false,
      status: 401,
      error: 'auth_required',
      message: 'Notes stay on this device until the preview has the demo passcode or a read token. Use Export notes, and do not paste secrets into chat.',
    };
  }
  return { ok: true, via: 'local' };
}

export function storageAvailable() {
  return Boolean(blobToken());
}

function emptyState() {
  return { version: STATE_VERSION, updatedAt: null, tasks: {}, edgeConfigId: EDGE_CONFIG_ID };
}

export async function readRemoteState() {
  const token = blobToken();
  if (!token) return { ...emptyState(), storage: 'none' };
  const { head } = await import('@vercel/blob');
  let meta;
  try {
    meta = await head(BLOB_PATHNAME, { token });
  } catch {
    return { ...emptyState(), storage: 'blob' };
  }
  const res = await fetch(meta.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return { ...emptyState(), storage: 'blob' };
  const raw = await res.json();
  return { ...emptyState(), ...raw, tasks: parseOverlay(raw.tasks), storage: 'blob' };
}

export async function writeRemoteState(overlay, previous) {
  const token = blobToken();
  if (!token) return { ok: false, storage: 'none' };
  const merged = mergeOverlays(previous?.tasks, overlay);
  const body = {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    tasks: merged,
    edgeConfigId: EDGE_CONFIG_ID,
  };
  const { put } = await import('@vercel/blob');
  await put(BLOB_PATHNAME, JSON.stringify(body), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    token,
  });
  return { ok: true, storage: 'blob', state: { ...body, storage: 'blob' } };
}
