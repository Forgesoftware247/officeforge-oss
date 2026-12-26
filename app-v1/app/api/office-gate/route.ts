import { NextRequest, NextResponse } from 'next/server';
import { demoCookieValue } from '@/lib/gate';
import { clientIp, passcodeLimiter, passwordsMatch } from '@/lib/passcode.mjs';

export async function POST(req: NextRequest) {
  const want = await demoCookieValue();
  if (!want) return NextResponse.json({ ok: false, error: 'gate not configured' }, { status: 500 });
  const ip = clientIp(req);
  const pre = passcodeLimiter.check(ip);
  if (!pre.ok) {
    return NextResponse.json(
      { ok: false, error: 'too many attempts', retryAfter: pre.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(pre.retryAfterSec) } },
    );
  }
  const body = await req.json().catch(() => ({}));
  if (!passwordsMatch(body.password, process.env.OFFICE_DEMO_PASSWORD)) {
    const after = passcodeLimiter.recordFailure(ip);
    if (!after.ok) {
      return NextResponse.json(
        { ok: false, error: 'too many attempts', retryAfter: after.retryAfterSec },
        { status: 429, headers: { 'Retry-After': String(after.retryAfterSec) } },
      );
    }
    return NextResponse.json({ ok: false, error: 'wrong passcode' }, { status: 401 });
  }
  passcodeLimiter.recordSuccess(ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set('of_demo', want, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return res;
}
