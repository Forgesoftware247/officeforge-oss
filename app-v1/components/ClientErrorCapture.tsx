'use client';
// Mounted only when the server sees OF_CLIENT_ERRORS=on.
// This file does not read the flag. A healthy render adds no DOM node.
// The fallback does not show the error text.

import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { describeClientFault, sanitizeClientError, shouldLogClientError } from '@/lib/client-error-report.mjs';

const SEEN = new Set<string>();

function reportClientError(version: string, fault: unknown, stackFallback = '') {
  if (typeof window === 'undefined') return;
  const described = describeClientFault(fault);
  const payload = sanitizeClientError({
    route: `${window.location.pathname}${window.location.search}`,
    message: described.message,
    stack: described.stack || stackFallback,
    version,
  });
  if (!shouldLogClientError(payload)) return;
  const key = `${payload.route}\n${payload.message}\n${payload.stack}`;
  if (SEEN.has(key) || SEEN.size >= 20) return;
  SEEN.add(key);
  fetch('/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}

function ClientErrorListener({ version }: { version: string }) {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      reportClientError(version, event.error ?? event.message);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      reportClientError(version, event.reason);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [version]);
  return null;
}

type BoundaryProps = { version: string; children: ReactNode };
type BoundaryState = { failed: boolean };

class ClientErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportClientError(this.props.version, error, info.componentStack ?? '');
  }

  render() {
    if (this.state.failed) {
      return (
        <p className="notice" role="alert">
          This screen hit an error.{' '}
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
        </p>
      );
    }
    return this.props.children;
  }
}

export default function ClientErrorCapture({ version, children }: { version: string; children: ReactNode }) {
  return (
    <ClientErrorBoundary version={version}>
      <ClientErrorListener version={version} />
      {children}
    </ClientErrorBoundary>
  );
}
