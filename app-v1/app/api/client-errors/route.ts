// POST /api/client-errors — one JSON line on the server log. No database.
// OF_CLIENT_ERRORS off: 404, and the body is not read.
import { NextResponse } from 'next/server';
import { sanitizeClientError, shouldLogClientError } from '@/lib/client-error-report.mjs';
import { clientErrorsEnabled } from '@/lib/client-errors.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BODY = 8000;

function notFound() {
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

function originOk(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  // Host is what the browser connected to. req.url can be an internal name
  // that does not match Origin, which would drop a real report.
  const host = req.headers.get('host')?.trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function readBody(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buf.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(buf);
}

export async function GET() {
  return notFound();
}

export async function POST(req: Request) {
  if (!clientErrorsEnabled()) return notFound();
  if (!originOk(req)) return notFound();
  const text = await readBody(req);
  if (text == null) return new NextResponse(null, { status: 204 });
  let parsed: unknown;
  try { parsed = text ? JSON.parse(text) : {}; } catch { return new NextResponse(null, { status: 204 }); }
  const payload = sanitizeClientError(parsed);
  if (shouldLogClientError(payload)) {
    console.log(JSON.stringify({
      source: 'of.client_error',
      route: payload.route,
      message: payload.message,
      stack: payload.stack,
      version: payload.version,
    }));
  }
  return new NextResponse(null, { status: 204 });
}
