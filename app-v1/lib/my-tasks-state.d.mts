import type { TaskOverlay } from './my-tasks.mjs';

export const BLOB_PATHNAME: 'my-tasks-state.json';
export const STATE_VERSION: 1;
export function blobToken(): string | null;
export function readToken(): string | null;
export function demoPasswordSet(): boolean;
export function authorizeStateRequest(req: { headers: { get(name: string): string | null } }): { ok: boolean; via?: string; status?: number; error?: string; message?: string };
export function storageAvailable(): boolean;
export function readRemoteState(): Promise<{ version: number; updatedAt: string | null; tasks: TaskOverlay; storage: 'none' | 'blob'; edgeConfigId: string }>;
export function writeRemoteState(overlay: TaskOverlay, previous?: { tasks?: TaskOverlay } | null): Promise<{ ok: boolean; storage: 'none' | 'blob'; state?: { version: number; updatedAt: string; tasks: TaskOverlay; storage: 'blob'; edgeConfigId: string } }>;
