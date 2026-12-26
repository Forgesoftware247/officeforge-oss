export declare const UNDEFINED_TABLE: '42P01';
export declare function isMissingTableError(error: unknown): boolean;
export type LoadResult<T> = { ok: true; value: T } | { ok: false; setupRequired: true };
export declare function loadOrSetupRequired<T>(loader: () => Promise<T> | T): Promise<LoadResult<T>>;
