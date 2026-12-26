import { NextRequest, NextResponse } from 'next/server';
import { demoCookieValue } from '@/lib/gate';
import { isDemoGateBypassed } from '@/lib/demo-gate-flag.mjs';
import { isFollowUpsPageHidden } from '@/lib/follow-ups.mjs';

// /api/sync and /api/webhooks are open at the middleware layer ONLY so
// machine callers are not redirected to /unlock: every such route enforces
// auth itself via lib/sync-auth.ts (demo cookie OR SYNC_API_KEY header)
// and returns 401 JSON when neither is present. No other route reads the
// sync key.
// /api/health and /api/client-errors are open so a check gets JSON instead
// of a redirect. Health reports table presence only. Client errors are 404
// unless OF_CLIENT_ERRORS is on, and then they log one line and store nothing.
const OPEN_PATHS = ['/unlock', '/api/office-gate', '/api/demo-setup', '/api/sync', '/api/webhooks', '/api/health', '/api/client-errors'];

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // My Tasks state does not use the database. Do not 503 it when
  // DATABASE_URL is missing, and never let this path hit Field Oak's DB.
  // Health must answer when DATABASE_URL is unset (degraded, not a crash).
  // Client-error reports do not use the database.
  const dbOptionalApi = path === '/api/office-gate' || path.startsWith('/api/office-gate/')
    || path === '/api/my-tasks' || path.startsWith('/api/my-tasks/')
    || path === '/api/health' || path.startsWith('/api/health/')
    || path === '/api/client-errors' || path.startsWith('/api/client-errors/');
  if (
    path.startsWith('/api') &&
    !dbOptionalApi &&
    !process.env.DATABASE_URL?.trim()
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: 'database_not_configured',
        message: 'Oak Office has no database configured. Set DATABASE_URL on the Vercel project to a Neon pooled connection string (the owner does this in the Vercel dashboard; never paste it in chat), then redeploy the preview.',
      },
      { status: 503 }
    );
  }
  // Pre-launch demo bypass: /unlock is otherwise an OPEN_PATH, so this
  // redirect has to run first. Flip DISABLE_DEMO_GATE=false to restore
  // the passcode form and the cookie check below.
  if (isDemoGateBypassed() && (path === '/unlock' || path.startsWith('/unlock/'))) {
    const home = req.nextUrl.clone();
    home.pathname = '/';
    home.search = '';
    return NextResponse.redirect(home);
  }
  if (OPEN_PATHS.some((p) => path === p || path.startsWith(p + '/'))) {
    return NextResponse.next();
  }
  // Flag off: real 404, same screen as any other missing page. A loading.tsx
  // skeleton would otherwise stream the not-found UI with status 200.
  // Read the env inside the request so a later `on` is not baked in at build.
  if (isFollowUpsPageHidden(path, { FF_FOLLOW_UPS: process.env.FF_FOLLOW_UPS })) {
    const missing = req.nextUrl.clone();
    missing.pathname = '/__follow-ups-off';
    return NextResponse.rewrite(missing);
  }
  if (isDemoGateBypassed()) return NextResponse.next();
  const want = await demoCookieValue();
  if (!want) return NextResponse.next();
  if (req.cookies.get('of_demo')?.value === want) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = '/unlock';
  return NextResponse.redirect(url);
}

// Public app-icon/manifest files skip the demo gate so browsers and the
// home-screen installer can fetch them (static art only, no data).
export const config = { matcher: ['/((?!_next/static|_next/image|favicon|icon-|icon\\.svg|apple-touch-icon|manifest\\.json).*)'] };
