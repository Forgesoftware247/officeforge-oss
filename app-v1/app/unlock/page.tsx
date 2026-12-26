'use client';
import { useRef, useState } from 'react';
import { createUnlockSubmitter, type UnlockSubmitter } from '@/lib/unlock-submit.mjs';

export default function UnlockPage() {
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const passcodeRef = useRef<HTMLInputElement>(null);
  // One request per attempt while a request is in flight (lib/unlock-submit.mjs).
  // The button uses aria-disabled, not disabled, so it keeps focus during
  // the attempt; after a failure focus returns to the passcode, selected.
  const submitter = useRef<UnlockSubmitter | null>(null);
  if (!submitter.current) {
    submitter.current = createUnlockSubmitter({
      fetchImpl: (url, init) => fetch(url, init),
      navigate: (to) => { window.location.href = to; },
      onBusy: setBusy,
      onMessage: setMsg,
      onFailed: () => {
        const el = passcodeRef.current;
        if (el) { el.focus(); el.select(); }
      },
      messages: {
        working: 'Unlocking…',
        wrong: 'Wrong passcode. Try again.',
        network: 'Could not reach the server. Check your connection and try again.',
      },
    });
  }
  function unlock(e: React.FormEvent) {
    e.preventDefault();
    void submitter.current?.submit(password);
  }
  return (
    <section className="panel">
      <div className="heading">
        <div>
          <small>OFFICE OPERATIONS</small>
          <h1>Sign in</h1>
        </div>
        <b className="pill">Demo</b>
      </div>
      <p className="notice">Demo build — fake data only. Enter the demo passcode to continue.</p>
      {/* Password-manager autofill (Apple Passwords, Google Password Manager,
          1Password, ...): a real POST form with a submit button, so Enter
          submits and the manager sees a sign-in. The office shares one
          passcode, so the fixed hidden username gives the saved credential a
          stable label. With JS on it is never sent (unlock() posts only the
          passcode); with JS off the native POST to /unlock carries it in the
          body and the page ignores it. See docs/AUTH_FORMS.md. */}
      <form method="post" action="/unlock" onSubmit={unlock}>
        <input type="text" name="username" autoComplete="username" value="OfficeForge" readOnly hidden aria-label="Account" tabIndex={-1} />
        <label>Demo passcode
          <input type="password" id="office-passcode" name="password" aria-describedby="unlock-status" ref={passcodeRef} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <button type="submit" className="primary" aria-disabled={busy} aria-busy={busy}>Unlock demo</button>
      </form>
      {/* Always rendered so screen readers announce each new status (wrong
          passcode, network error) while focus returns to the passcode. */}
      <p id="unlock-status" role="alert" aria-live="assertive" style={msg ? undefined : { margin: 0 }}>{msg}</p>
    </section>
  );
}
