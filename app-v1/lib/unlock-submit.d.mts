export type UnlockResult = 'ok' | 'wrong' | 'network' | 'ignored';
export type UnlockSubmitter = { isBusy(): boolean; submit(password: string): Promise<UnlockResult> };
export function createUnlockSubmitter(deps: {
  fetchImpl: (url: string, init: RequestInit) => Promise<{ ok: boolean }>;
  navigate: (to: string) => void;
  onBusy: (busy: boolean) => void;
  onMessage: (msg: string) => void;
  onFailed: () => void;
  messages: { working: string; wrong: string; network: string };
}): UnlockSubmitter;
