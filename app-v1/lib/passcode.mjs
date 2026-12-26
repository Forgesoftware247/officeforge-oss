// Timing-safe passcode compare and a small in-memory limiter for the
// Oak Office demo gate and demo-setup. Keys are hashed so the passcode
// and raw IP are not stored in the map. Never log the passcode.
import { createHash, timingSafeEqual } from 'node:crypto';

export const PASSCODE_WINDOW_MS = 15 * 60 * 1000;
export const PASSCODE_MAX_FAILURES = 5;
export const PASSCODE_LOCKOUT_MS = 15 * 60 * 1000;

export function passwordsMatch(candidate, expected) {
  if (typeof candidate !== 'string' || !expected) return false;
  const a = createHash('sha256').update(candidate).digest();
  const b = createHash('sha256').update(expected).digest();
  return a.length === b.length && timingSafeEqual(a, b);
}

function hashKey(s) {
  return createHash('sha256').update(s).digest('hex');
}

export function createPasscodeLimiter(opts = {}) {
  const nowFn = opts.now ?? Date.now;
  const map = new Map();
  function bucket(ip, now) {
    const key = hashKey(ip || 'unknown');
    let b = map.get(key);
    if (!b || (b.lockedUntil <= now && now - b.windowStart > PASSCODE_WINDOW_MS)) {
      b = { failures: 0, windowStart: now, lockedUntil: 0 };
      map.set(key, b);
    }
    return b;
  }
  return {
    check(ip) {
      const now = nowFn();
      const b = bucket(ip, now);
      if (b.lockedUntil > now) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - now) / 1000)) };
      }
      return { ok: true };
    },
    recordFailure(ip) {
      const now = nowFn();
      const b = bucket(ip, now);
      if (b.lockedUntil > now) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - now) / 1000)) };
      }
      if (now - b.windowStart > PASSCODE_WINDOW_MS) {
        b.failures = 0;
        b.windowStart = now;
        b.lockedUntil = 0;
      }
      b.failures += 1;
      if (b.failures >= PASSCODE_MAX_FAILURES) {
        b.lockedUntil = now + PASSCODE_LOCKOUT_MS;
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - now) / 1000)) };
      }
      return { ok: true };
    },
    recordSuccess(ip) {
      map.delete(hashKey(ip || 'unknown'));
    },
    reset() { map.clear(); },
  };
}

export const passcodeLimiter = createPasscodeLimiter();

export function clientIp(req) {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

export function tooMany(retryAfterSec) {
  return { error: 'too many attempts', retryAfter: retryAfterSec, status: 429 };
}
