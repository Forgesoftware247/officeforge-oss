// Sign-in submit logic for /unlock, kept out of the component so it can be
// tested as behaviour (tests/autofill.test.mjs). One request per attempt
// while a request is in flight: a second submit (Enter plus a click, or a
// password manager's auto-submit plus Enter) is ignored, so one sign-in
// never burns two lockout attempts. The lock is released after a wrong
// passcode or a network error, and stays held while the browser navigates
// away after a success. Never log or store the passcode.

/**
 * @param {{
 *   fetchImpl: (url: string, init: RequestInit) => Promise<{ ok: boolean }>,
 *   navigate: (to: string) => void,
 *   onBusy: (busy: boolean) => void,
 *   onMessage: (msg: string) => void,
 *   onFailed: () => void,
 *   messages: { working: string, wrong: string, network: string },
 * }} deps
 */
export function createUnlockSubmitter(deps) {
  let inFlight = false;
  return {
    isBusy() {
      return inFlight;
    },
    /** @returns {Promise<'ok' | 'wrong' | 'network' | 'ignored'>} */
    async submit(password) {
      if (inFlight) return 'ignored';
      inFlight = true;
      deps.onBusy(true);
      let navigating = false;
      try {
        deps.onMessage(deps.messages.working);
        const res = await deps.fetchImpl('/api/office-gate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        if (res.ok) {
          navigating = true;
          deps.navigate('/');
          return 'ok';
        }
        deps.onMessage(deps.messages.wrong);
        return 'wrong';
      } catch {
        // Network failure or a blocked request: no unhandled rejection,
        // and the person can simply try again.
        deps.onMessage(deps.messages.network);
        return 'network';
      } finally {
        if (!navigating) {
          inFlight = false;
          deps.onBusy(false);
          deps.onFailed();
        }
      }
    },
  };
}
