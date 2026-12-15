/**
 * The create form's working copy of a task with steps. Pure, so moving and
 * removing steps is a unit test.
 *
 * "Starts after" is kept as step keys, not positions, so a link follows its
 * step when steps move. A step may only start after an earlier one; a move
 * that would put a prerequisite after its step drops that link.
 */

import type { TaskSize } from '$lib/tasks/sizes';
import type { TaskAudience } from '$lib/tasks/types';

export interface StepDraft {
	key: string;
	title: string;
	descriptionMd: string;
	deliverable: string;
	size: TaskSize | null;
	/** Keys of earlier steps. */
	startsAfter: string[];
}

export function blankStep(key: string): StepDraft {
	return { key, title: '', descriptionMd: '', deliverable: '', size: null, startsAfter: [] };
}

/** Keep only links to steps that come earlier. */
export function dropForwardLinks(steps: StepDraft[]): StepDraft[] {
	return steps.map((s, i) => {
		const earlier = new Set(steps.slice(0, i).map((x) => x.key));
		const startsAfter = s.startsAfter.filter((k) => earlier.has(k));
		return startsAfter.length === s.startsAfter.length ? s : { ...s, startsAfter };
	});
}

/** Move step `i` one place up (-1) or down (+1). */
export function moveStep(steps: StepDraft[], i: number, by: -1 | 1): StepDraft[] {
	const j = i + by;
	if (i < 0 || i >= steps.length || j < 0 || j >= steps.length) return steps;
	const next = [...steps];
	[next[i], next[j]] = [next[j], next[i]];
	return dropForwardLinks(next);
}

/** Remove step `i`, and every link to it. */
export function removeStep(steps: StepDraft[], i: number): StepDraft[] {
	const gone = steps[i]?.key;
	return steps
		.filter((_, x) => x !== i)
		.map((s) =>
			s.startsAfter.includes(gone)
				? { ...s, startsAfter: s.startsAfter.filter((k) => k !== gone) }
				: s
		);
}

/** What `POST /api/tasks` takes for a task with steps. */
export function groupPayload(title: string, steps: StepDraft[], whoCanTake: TaskAudience) {
	const index = new Map(steps.map((s, i) => [s.key, i]));
	return {
		title,
		steps: steps.map((s) => ({
			title: s.title,
			descriptionMd: s.descriptionMd,
			deliverable: s.deliverable,
			size: s.size,
			whoCanTake,
			startsAfter: s.startsAfter
				.map((k) => index.get(k))
				.filter((n): n is number => n !== undefined)
		}))
	};
}
