export type ErrorCopy = { kicker: string; title: string; body: string };
export function describeError(error: unknown): ErrorCopy;
