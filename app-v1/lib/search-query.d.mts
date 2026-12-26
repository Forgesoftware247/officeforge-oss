export const MIN_QUERY: number;
export const MAX_QUERY: number;
export function normalizeQuery(raw: unknown): string;
export function likePattern(q: string): string;
export function phoneDigits(q: string): string | null;
export function isTypingTarget(target: unknown): boolean;
