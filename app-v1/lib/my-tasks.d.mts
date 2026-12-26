export const COLUMN_KEYS: readonly ['todo', 'waiting', 'in_progress', 'done'];
export const DEFAULT_COLUMNS: readonly { key: 'todo' | 'waiting' | 'in_progress' | 'done'; label: string }[];
export const PROJECTS: readonly ['Forge Software', 'Harbor Lawn Care', 'Forge Inventions', 'Sites & Links'];
export const PRIORITIES: readonly ['high', 'medium', 'low'];
export const ACTIONS: readonly ['approved', 'killed', 'later'];
export const BOARDS: readonly { key: BoardKey; path: string; label: string }[];
export const BOARD_KEYS: readonly BoardKey[];
export const SOURCE_KINDS: readonly ['email', 'chat', 'call', 'repo'];
export const OVERLAY_STORAGE_KEY: 'officeforge.my-tasks.overlay.v1';
export const MAX_NOTE_LENGTH: 4000;
export const ACTION_RESULTS: {
  readonly approved: { readonly column: 'done'; readonly action: 'approved' };
  readonly killed: { readonly column: 'done'; readonly action: 'killed' };
  readonly later: { readonly column: 'todo'; readonly action: 'later' };
};
export const EDGE_CONFIG_ID: 'ecfg_example_officeforge_demo';
export const EDGE_CONFIG_SLUG: 'officeforge-my-tasks';
export const BLOB_STORE_ID: 'store_example_officeforge_demo';

export type BoardKey = 'owner' | 'crew' | 'other';
export type Member = { id: string; name: string; role: string | null; email: string | null; access: string | null };
export type TaskSource = { kind: 'email' | 'chat' | 'call' | 'repo'; date: string | null; subject: string | null };
export type ColumnKey = (typeof COLUMN_KEYS)[number];
export type Project = (typeof PROJECTS)[number];
export type Priority = (typeof PRIORITIES)[number];
export type TaskAction = (typeof ACTIONS)[number];
export type TaskLink = { label: string; href: string };

export type Task = {
  id: string;
  title: string;
  detail: string | null;
  project: Project;
  priority: Priority;
  due: string | null;
  column: ColumnKey;
  links: TaskLink[];
  steps: string[];
  assignee: string | null;
  previousAssignee: string | null;
  source: TaskSource | null;
  nextStep: string | null;
  link: string | null;
  linkLabel: string | null;
  action: TaskAction | null;
  actedAt: string | null;
  done: boolean;
  notes: string;
  previousColumn: ColumnKey | null;
};

export type TaskBoard = {
  board: BoardKey;
  title: string;
  members: Member[];
  version: number;
  updated: string | null;
  source: string | null;
  note: string | null;
  columns: { key: ColumnKey; label: string }[];
  projects: Project[];
  tasks: Task[];
};

export type TaskOverlay = Record<string, {
  column?: ColumnKey;
  action?: TaskAction | null;
  actedAt?: string | null;
  done?: boolean;
  notes?: string;
  previousColumn?: ColumnKey | null;
}>;

export function parseBoard(raw: unknown): TaskBoard;
export function applyAction(task: Task, action: TaskAction, actedAt: string): Task;
export function applyDone(task: Task, done: boolean, actedAt: string): Task;
export function applyNotes(task: Task, notes: string, actedAt: string): Task;
export function applyOverlay(tasks: readonly Task[], overlay: TaskOverlay | null | undefined): Task[];
export function overlayFromTasks(seedTasks: readonly Task[], currentTasks: readonly Task[]): TaskOverlay;
export function mergeOverlays(base: unknown, incoming: unknown): TaskOverlay;
export function tasksInColumn(tasks: readonly Task[], columnKey: ColumnKey): Task[];
export function compareTasks(a: Task, b: Task): number;
export function isOverdue(due: string | null, today: string): boolean;
export function actionLabel(action: TaskAction | null | undefined): string | null;
export function formatDue(due: string | null, today: string): { text: string; overdue: boolean } | null;
export function parseOverlay(raw: unknown): TaskOverlay;
export function exportState(tasks: readonly Task[], meta?: Record<string, unknown>): {
  version: number;
  exportedAt: string;
  tasks: Record<string, { title: string; done: boolean; notes: string; column: ColumnKey; action: TaskAction | null; actedAt: string | null }>;
};
