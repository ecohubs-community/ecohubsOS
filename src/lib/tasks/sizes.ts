/**
 * Task sizes and what each one pays.
 *
 * Isomorphic on purpose: the create form shows these numbers and the server
 * pays them, so both read this one table. XP is never stored here — it comes
 * from `xpFromEco`, the same rule grants use, so tasks and grants cannot drift
 * apart.
 *
 * A task copies its base ECO when it is created, so changing an amount here
 * only affects tasks created afterwards.
 */

import { xpFromEco } from '$lib/policy';

export type TaskSize = 'trivial' | 'easy' | 'medium' | 'hard';

export interface SizeInfo {
	readonly id: TaskSize;
	/** What members see, e.g. "Medium". */
	readonly label: string;
	/** One line on how big the work is, e.g. "One to four hours". */
	readonly description: string;
	/** Base ECO paid on approval, before any on-time or late adjustment. */
	readonly eco: number;
	/** Derived from `eco` at the grant ratio. */
	readonly xp: number;
}

function size(id: TaskSize, label: string, description: string, eco: number): SizeInfo {
	return Object.freeze({ id, label, description, eco, xp: xpFromEco(eco) });
}

/** Smallest first: the order the size select lists them in. */
export const TASK_SIZES: readonly SizeInfo[] = Object.freeze([
	size('trivial', 'Trivial', 'A quick fix or a small tweak', 30),
	size('easy', 'Easy', 'Under an hour', 100),
	size('medium', 'Medium', 'One to four hours', 250),
	size('hard', 'Hard', 'Four to eight hours', 475)
]);

const BY_ID = new Map(TASK_SIZES.map((s) => [s.id, s]));

export function isTaskSize(value: unknown): value is TaskSize {
	return typeof value === 'string' && BY_ID.has(value as TaskSize);
}

export function getSize(id: TaskSize): SizeInfo {
	// The type guarantees a hit; the throw only fires on an unchecked cast.
	const found = BY_ID.get(id);
	if (!found) throw new Error(`Unknown task size: ${id}`);
	return found;
}

/** The one wording for a reward, e.g. "250 ECO · 375 XP". */
export function formatReward(eco: number, xp: number): string {
	return `${eco} ECO · ${xp} XP`;
}
