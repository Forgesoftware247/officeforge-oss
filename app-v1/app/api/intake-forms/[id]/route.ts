import { NextRequest, NextResponse } from 'next/server';
import { getFormWithFields, UUID_RE } from '@/lib/marketing';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'form id malformed' }, { status: 400 });
  }
  const { form, fields } = await getFormWithFields(id);
  if (!form) {
    return NextResponse.json({ ok: false, error: 'unknown form' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, form, fields });
}
