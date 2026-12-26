import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { getFormWithFields, UUID_RE } from '@/lib/marketing';

export async function POST(
  req: NextRequest,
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
  const body = await req.json().catch(() => ({}));
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!label) return NextResponse.json({ ok: false, error: 'label required' }, { status: 400 });
  // Field type is free TEXT by design (same generic-shape rule as
  // campaign channel): the UI suggests common types, the DB never
  // constrains them, so a new vertical's field type needs no migration.
  const field_type =
    typeof body.field_type === 'string' && body.field_type.trim()
      ? body.field_type.trim()
      : 'text';
  const required = body.required === true;
  let sort_order: number;
  if (body.sort_order === undefined || body.sort_order === null || body.sort_order === '') {
    const max = await qOne<{ m: number }>(
      'SELECT COALESCE(MAX(sort_order), -1)::int AS m FROM intake_form_fields WHERE form_id = $1',
      [id]
    );
    sort_order = (max?.m ?? -1) + 1;
  } else {
    // Number() coercion matches the O2 deals convention (S-4, deliberate).
    sort_order = Number(body.sort_order);
    // M-1: sort_order is an INT column — range-check INT32 before
    // insert, so an out-of-range value is a 400, never a pg 500.
    if (
      !Number.isInteger(sort_order) ||
      sort_order < -2147483648 ||
      sort_order > 2147483647
    ) {
      return NextResponse.json(
        { ok: false, error: 'sort_order must be an integer within INT32 range' },
        { status: 400 }
      );
    }
  }
  // Conditional visibility: the condition field must be another field
  // OF THIS FORM (never a cross-form reference, never the field itself
  // — a new field has no id yet, so self-reference is impossible here,
  // but the same-form check is what keeps the rule meaningful).
  let condition_field_id: string | null = null;
  let condition_value: string | null = null;
  if (body.condition_field_id !== undefined && body.condition_field_id !== null && body.condition_field_id !== '') {
    if (typeof body.condition_field_id !== 'string' || !UUID_RE.test(body.condition_field_id)) {
      return NextResponse.json({ ok: false, error: 'condition_field_id malformed' }, { status: 400 });
    }
    if (!fields.some((f) => f.id === body.condition_field_id)) {
      return NextResponse.json(
        { ok: false, error: 'condition_field_id must be another field of this form' },
        { status: 400 }
      );
    }
    condition_value =
      typeof body.condition_value === 'string' ? body.condition_value.trim() : '';
    if (!condition_value) {
      return NextResponse.json(
        { ok: false, error: 'condition_value required when condition_field_id is set' },
        { status: 400 }
      );
    }
    condition_field_id = body.condition_field_id;
  }
  const rows = await q(
    `INSERT INTO intake_form_fields (form_id, label, field_type, required, sort_order, condition_field_id, condition_value)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, form_id, label, field_type, required, sort_order, condition_field_id, condition_value, created_at`,
    [id, label, field_type, required, sort_order, condition_field_id, condition_value]
  );
  return NextResponse.json({ ok: true, field: rows[0] });
}
