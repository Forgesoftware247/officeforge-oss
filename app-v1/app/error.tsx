'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import '@/app/states.css';
import { describeError } from '@/lib/error-copy.mjs';

// Route-level error boundary. Never renders the raw error message or stack
// (they can carry SQL or connection details); it shows plain-language copy
// plus Next's opaque digest so the office can quote it when reporting.
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Oak Office page error', error.digest ?? '');
  }, [error]);
  const copy = describeError(error);
  return (
    <section className="state-panel state-error" role="alert" aria-labelledby="err-title">
      <div className="state-icon" aria-hidden="true">!</div>
      <span className="state-kicker">{copy.kicker}</span>
      <h1 id="err-title">{copy.title}</h1>
      <p>{copy.body}</p>
      <div className="state-actions">
        <button type="button" className="primary" onClick={() => reset()}>Try again</button>
        <Link href="/">Dashboard</Link>
      </div>
      {error.digest ? <p><code>Reference: {error.digest}</code></p> : null}
    </section>
  );
}
