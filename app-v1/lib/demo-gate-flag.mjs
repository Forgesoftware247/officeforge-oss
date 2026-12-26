// Temporary pre-launch bypass of the Oak Office demo passcode gate.
// Unset (the demo default) skips the unlock screen so demoing and testing
// need no passcode. Set DISABLE_DEMO_GATE=false to restore the full gate.
// The unlock page, /api/office-gate, cookie checks, and passcode compare
// stay in the tree either way; this flag only short-circuits them.

const GATE_RESTORED = new Set(['false', '0', 'off', 'no']);

export function isDemoGateBypassed(env = process.env) {
  const v = String(env.DISABLE_DEMO_GATE ?? '').trim().toLowerCase();
  return !GATE_RESTORED.has(v);
}
