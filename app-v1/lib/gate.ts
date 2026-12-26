// Demo passcode gate. Uses Web Crypto (available in both Edge middleware and
// Node routes) so the same code runs everywhere. Cookie value = hex SHA-256
// of the passcode — the demo gate, not real auth.
// Middleware short-circuits this check while isDemoGateBypassed() is true
// (DISABLE_DEMO_GATE unset). Set DISABLE_DEMO_GATE=false to enforce it again.
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function demoCookieValue(): Promise<string | null> {
  const pw = process.env.OFFICE_DEMO_PASSWORD;
  if (!pw) return null;
  return sha256Hex(pw);
}
