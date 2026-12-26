export const PASSCODE_WINDOW_MS: number;
export const PASSCODE_MAX_FAILURES: number;
export const PASSCODE_LOCKOUT_MS: number;
export function passwordsMatch(candidate: unknown, expected: string | undefined): boolean;
export type PasscodeLimitResult = { ok: true } | { ok: false; retryAfterSec: number };
export type PasscodeLimiter = {
  check(ip: string): PasscodeLimitResult;
  recordFailure(ip: string): PasscodeLimitResult;
  recordSuccess(ip: string): void;
  reset(): void;
};
export function createPasscodeLimiter(opts?: { now?: () => number }): PasscodeLimiter;
export const passcodeLimiter: PasscodeLimiter;
export function clientIp(req: Request): string;
export function tooMany(retryAfterSec: number): { error: string; retryAfter: number; status: number };
