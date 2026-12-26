// Sync-receiver auth (sync hardening pass, 2026-11-04). The /api/sync/*
// routes are machine endpoints, so they cannot rely on the browser-only
// demo-cookie middleware redirect alone: middleware lists /api/sync as an
// OPEN_PATH and each sync route calls requireSyncAuth() itself, returning
// 401 JSON instead of a redirect.
//
// Two independent credentials, either one suffices (sync routes ONLY —
// no other route reads the sync key):
//   1. The demo passcode cookie (of_demo), same value the middleware
//      checks for browser routes. This keeps the existing cookie path
//      working unchanged.
//   2. A sync API key: request header `x-officeforge-sync-key` compared
//      against the SYNC_API_KEY environment variable. The comparison
//      hashes both sides with SHA-256 first so timingSafeEqual always
//      compares equal-length buffers. The key value is NEVER logged,
//      printed, or committed — it lives only in the environment (Vercel
//      project env for the demo, shell env for local exercise).
//
// Fail closed: if SYNC_API_KEY is unset, the key path is simply
// unavailable and the receiver stays cookie-gated. If neither a passcode
// nor a key is configured, sync routes deny (401) — deliberately stricter
// than the middleware's no-passcode-means-open behavior for browser
// routes, because a machine endpoint with no credential configured must
// not silently become public.
import type { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { isDemoGateBypassed } from './demo-gate-flag.mjs';
import { demoCookieValue, sha256Hex } from './gate';

export const SYNC_KEY_HEADER = 'x-officeforge-sync-key';

async function cookieOk(req: NextRequest): Promise<boolean> {
  const want = await demoCookieValue();
  if (!want) return false;
  const got = req.cookies.get('of_demo')?.value;
  return got === want;
}

async function keyOk(req: NextRequest): Promise<boolean> {
  const configured = process.env.SYNC_API_KEY;
  if (!configured) return false;
  const presented = req.headers.get(SYNC_KEY_HEADER);
  if (!presented) return false;
  // Hash both sides: equal-length buffers for timingSafeEqual, and the
  // raw key value never participates in a comparison or log line.
  const a = await sha256Hex(configured);
  const b = await sha256Hex(presented);
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

// True when the request carries the demo cookie OR a valid sync key.
// When the pre-launch demo bypass is on, these routes stay reachable
// without a cookie so demoing does not 401. The cookie and key checks
// below stay in place and run again as soon as DISABLE_DEMO_GATE=false.
export async function isSyncAuthorized(req: NextRequest): Promise<boolean> {
  if (isDemoGateBypassed()) return true;
  if (await cookieOk(req)) return true;
  if (await keyOk(req)) return true;
  return false;
}
