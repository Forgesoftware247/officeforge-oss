import { NextRequest, NextResponse } from 'next/server';
import { buildExportCsv, EXPORT_ENTITIES, isExportEntity } from '@/lib/exports';
import { exportFilename } from '@/lib/csv.mjs';

export const dynamic = 'force-dynamic';

// GET /api/export/contacts (or companies, deals, tickets, activities)
// Read-only CSV download. Behind the same passcode gate as every other
// /api route (middleware), and never cached by the browser or a CDN.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ entity: string }> }) {
  const { entity } = await params;
  if (!isExportEntity(entity)) {
    return NextResponse.json({ ok: false, error: `unknown export; use one of: ${EXPORT_ENTITIES.join(', ')}` }, { status: 404 });
  }
  const { csv, rows } = await buildExportCsv(entity);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${exportFilename(entity)}"`,
      'cache-control': 'no-store',
      'x-officeforge-rows': String(rows),
    },
  });
}
