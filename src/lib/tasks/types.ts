/**
 * The task board's vocabulary, shared by the schema, the rules and the pages.
 *
 * Plain values with no imports, so `schema.ts` can read it by relative path
 * (drizzle-kit does not resolve `$lib`) and the browser can read it too.
 */

export const TASK_STATES = [
	'open',
	'taken',
	'overdue',
	'in_review',
	'changes_requested',
	'done',
	'cancelled',
	'archived'
] as const;
export type TaskState = (typeof TASK_STATES)[number];

/** "Who can work on it". */
export const TASK_AUDIENCES = [
	'everyone',
	'some_experience',
	'experienced',
	'steward',
	'admin'
] as const;
export type TaskAudience = (typeof TASK_AUDIENCES)[number];

export const TASK_REVIEW_DECISIONS = ['approve', 'changes'] as const;
export type TaskReviewDecision = (typeof TASK_REVIEW_DECISIONS)[number];

/**
 * A proof image name: what the upload route returns, never a path. Here rather
 * than in `validation.ts` so plain-Node scripts (the Puckstack importer) can
 * load it through `$lib/server/tasks/images`.
 */
export const IMAGE_NAME = /^[a-z0-9]+\.(webp|jpg)$/;

/** States in which someone holds the task and counts it toward their limit. */
export const IN_PROGRESS_STATES = ['taken', 'overdue', 'changes_requested'] as const;

/** States in which someone holds the task. */
export const HELD_STATES = ['taken', 'overdue', 'in_review', 'changes_requested'] as const;

/** States nothing happens in any more, short of a steward reopening a cancel. */
export const FINAL_STATES = ['done', 'cancelled', 'archived'] as const;

export function isTaskState(value: unknown): value is TaskState {
	return typeof value === 'string' && (TASK_STATES as readonly string[]).includes(value);
}

export function isTaskAudience(value: unknown): value is TaskAudience {
	return typeof value === 'string' && (TASK_AUDIENCES as readonly string[]).includes(value);
}
