'use client';
// Delete button that asks once before deleting (study #10 / #6).
// Flag NEXT_PUBLIC_OF_SAFE_DELETE=on. Off = the exact one-tap button main
// renders today (same markup, same style, calls onDelete on click).
//
// On: the Delete button NEVER moves or disappears while the question is open
// (a second tap at the same spot cannot land on Move/Save). The question
// opens on its own line below it. After a successful delete, focus moves to
// the next row, else the previous row, else the heading above the list,
// else the row's own "Deleted." status line, whether or not the refresh
// removes the row.
import { useEffect, useId, useRef, useState } from 'react';
import { confirmQuestion, focusAfterDelete, focusPlan, isSafeDeleteEnabled, nextDeleteState, rowOf, type DeleteState } from '@/lib/safe-delete.mjs';

export const SAFE_DELETE_ON = isSafeDeleteEnabled(process.env.NEXT_PUBLIC_OF_SAFE_DELETE);

/** onDelete returns true when the server deleted the record.
 *  legacyNoType: flag-off markup only; main's step Delete has no type attribute. */
export function SafeDeleteButton({ onDelete, what, name, style, legacyNoType = false, enabled = SAFE_DELETE_ON }: {
  onDelete: () => Promise<boolean | void> | boolean | void;
  what: string;
  name?: string | null;
  style?: React.CSSProperties;
  legacyNoType?: boolean;
  enabled?: boolean;
}) {
  const [state, setState] = useState<DeleteState>('idle');
  const keepRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const groupRef = useRef<HTMLSpanElement>(null);
  const wasConfirming = useRef(false);
  const questionId = useId();
  useEffect(() => {
    if (state === 'confirming') {
      // preventScroll: focusing must not scroll the page, or the screen moves under a second tap.
      keepRef.current?.focus({ preventScroll: true });
      wasConfirming.current = true;
      // Only when the question would be completely off-screen, bring it into view.
      const g = groupRef.current?.getBoundingClientRect();
      if (g && g.top > window.innerHeight - 40) groupRef.current?.scrollIntoView({ block: 'nearest' });
    }
    else if (state === 'idle' && wasConfirming.current) { askRef.current?.focus(); wasConfirming.current = false; }
  }, [state]);

  if (!enabled) {
    return legacyNoType
      ? <button onClick={() => { void onDelete(); }} style={style}>Delete</button>
      : <button type="button" onClick={() => { void onDelete(); }} style={style}>Delete</button>;
  }
  const open = state === 'confirming' || state === 'deleting';
  async function confirm() {
    const row = rowOf(askRef.current);
    const plan = focusPlan(row);
    wasConfirming.current = false; // do not pull focus back to Delete after a success
    setState((s) => nextDeleteState(s, 'confirm'));
    let ok = false;
    try { ok = (await onDelete()) !== false; } catch { ok = false; }
    setState((s) => nextDeleteState(s, ok ? 'done' : 'failed'));
    if (ok) void focusAfterDelete(row, plan);
  }
  return (
    <>
      <button ref={askRef} type="button" aria-expanded={open}
        onClick={() => { if (open) keepRef.current?.focus({ preventScroll: true }); else setState((s) => nextDeleteState(s === 'done' ? 'idle' : s, 'ask')); }}
        onKeyDown={(e) => { if (open && state === 'confirming' && e.key === 'Escape') { e.preventDefault(); setState((s) => nextDeleteState(s, 'escape')); } }}
        style={{ ...style, minHeight: 44, marginLeft: 12 }}>Delete</button>
      {open && (
        <span ref={groupRef} role="group" aria-labelledby={questionId} className="safe-delete-confirm"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setState((s) => nextDeleteState(s, 'escape')); } }}
          style={{ flex: '1 1 100%', width: 0, minWidth: '100%', maxWidth: '100%', display: 'block' }}>
          <span style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', padding: '6px 10px', border: '1px solid var(--ff-danger-text, #B42318)', borderRadius: 10, background: 'var(--ff-danger-soft, #FEF3F2)' }}>
            <span id={questionId} role="alert" style={{ color: 'var(--ff-danger-text, #B42318)', fontWeight: 600 }}>{confirmQuestion(what, name)}</span>
            <button ref={keepRef} type="button" onClick={() => setState((s) => nextDeleteState(s, 'keep'))} disabled={state === 'deleting'} style={{ minHeight: 44, padding: '8px 14px' }}>Keep it</button>
            <button type="button" onClick={confirm} disabled={state === 'deleting'} style={{ minHeight: 44, padding: '8px 14px', background: 'var(--ff-danger-text, #9B1C12)', color: 'var(--ff-surface, #fff)', border: '1px solid var(--ff-danger-text, #9B1C12)' }}>{state === 'deleting' ? 'Deleting…' : 'Yes, delete'}</button>
          </span>
        </span>
      )}
    </>
  );
}
