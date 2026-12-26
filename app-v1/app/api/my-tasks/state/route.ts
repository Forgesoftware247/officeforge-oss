import { NextRequest, NextResponse } from 'next/server';
import { parseOverlay } from '@/lib/my-tasks.mjs';
import { authorizeStateRequest, readRemoteState, storageAvailable, writeRemoteState } from '@/lib/my-tasks-state.mjs';

export const dynamic = 'force-dynamic';

function fail(auth: { status?: number; error?: string; message?: string }) {
  return NextResponse.json(
    { ok: false, storage: 'local', error: auth.error, message: auth.message },
    { status: auth.status || 401 },
  );
}

export async function GET(req: NextRequest) {
  const auth = authorizeStateRequest(req);
  if (!auth.ok) return fail(auth);
  if (!storageAvailable()) {
    return NextResponse.json({
      ok: true,
      storage: 'local',
      tasks: {},
      message: 'No server store is connected yet. Use the done toggle, notes, and Export notes on this device.',
    });
  }
  try {
    const state = await readRemoteState();
    return NextResponse.json({ ok: true, ...state });
  } catch {
    return NextResponse.json({ ok: false, storage: 'local', error: 'read_failed' }, { status: 503 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = authorizeStateRequest(req);
  if (!auth.ok) return fail(auth);
  if (!storageAvailable()) {
    return NextResponse.json({
      ok: false,
      storage: 'local',
      error: 'store_unavailable',
      message: 'No server store is connected yet. Your notes stayed on this device. Use Export notes so they can be read later.',
    }, { status: 503 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }
  const incoming = parseOverlay((body as { tasks?: unknown } | null)?.tasks ?? body);
  try {
    const previous = await readRemoteState();
    const written = await writeRemoteState(incoming, previous);
    return NextResponse.json({ ok: true, ...written.state, merged: true });
  } catch {
    return NextResponse.json({ ok: false, storage: 'local', error: 'write_failed' }, { status: 503 });
  }
}
