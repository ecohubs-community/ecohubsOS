/**
 * What tasks pay. Isomorphic: the create form's "What it pays" panel and the
 * done box show the numbers the server pays with, from these functions.
 *
 * One rounding on the ECO, then `xpFromEco`, so a task and a grant of the same
 * ECO give the same XP. Boosts (PR 8) are added to the ECO after the XP is
 * worked out, so XP never comes from a boost.
 */

import { POLICY, xpFromEco } from '$lib/policy';

export interface PayoutInput {
	/** The task's base ECO (`tasks.reward_eco`). */
	base: number;
	bonusEarned: boolean;
	wentOverdue: boolean;
	/** ECO others added (PR 8). */
	boosts?: readonly number[];
}

export interface Payout {
	/** Everything paid in ECO, boosts included. */
	eco: number;
	/** From the task's own ECO only. */
	xp: number;
	/** The task's own ECO: base, plus on-time bonus, minus the late cut. */
	taskEco: number;
	/** The on-time bonus's share of `taskEco` (0 when not earned). */
	onTimeEco: number;
	/** What going overdue took off (0 when it did not). */
	lateEco: number;
	boostEco: number;
}

export function taskPayout({ base, bonusEarned, wentOverdue, boosts = [] }: PayoutInput): Payout {
	const { onTimeBonus, latePenalty } = POLICY.tasks;
	const exact = base * (bonusEarned ? 1 + onTimeBonus : 1) - (wentOverdue ? base * latePenalty : 0);
	const taskEco = Math.max(0, Math.round(exact));
	const onTimeEco = bonusEarned ? Math.round(base * onTimeBonus) : 0;
	const lateEco = wentOverdue ? Math.round(base * latePenalty) : 0;
	const boostEco = boosts.reduce((sum, b) => sum + Math.max(0, b), 0);
	return {
		eco: taskEco + boostEco,
		xp: xpFromEco(taskEco),
		taskEco,
		onTimeEco,
		lateEco,
		boostEco
	};
}

/**
 * The payout of a finished task, going by what was really paid when that is on
 * record. Puckstack paid by rules `taskPayout` cannot repeat (a bonus and a
 * late cut on the same task, say), so an imported task carries its payment.
 * When the two differ, one adjustment explains the gap instead of the bonus
 * and late parts.
 */
export function settledPayout(
	recordedEco: number | null | undefined,
	input: PayoutInput
): Payout & { adjustedEco: number } {
	const pay = taskPayout(input);
	if (recordedEco == null || recordedEco === pay.taskEco) return { ...pay, adjustedEco: 0 };
	return {
		eco: recordedEco + pay.boostEco,
		xp: xpFromEco(recordedEco),
		taskEco: recordedEco,
		onTimeEco: 0,
		lateEco: 0,
		boostEco: pay.boostEco,
		adjustedEco: recordedEco - input.base
	};
}

/** What a late give-back, an auto-release or an unanswered takeover costs. */
export function penaltyFor(base: number): number {
	return Math.round(base * POLICY.tasks.latePenalty);
}

/** The on-time extra a task of this base ECO pays. */
export function onTimeExtra(base: number): number {
	return Math.round(base * POLICY.tasks.onTimeBonus);
}

/** A task with steps pays this once every step is settled. */
export function groupBonusFor(bases: readonly number[]): number {
	return Math.round(bases.reduce((s, b) => s + b, 0) * POLICY.tasks.groupBonus);
}

/**
 * Split `bonus` by `bases`, largest remainder first, so the shares add up to
 * the bonus exactly. Ties go to the earlier step.
 *
 * 45 over [250, 100, 100] → [25, 10, 10].
 */
export function bonusShares(bonus: number, bases: readonly number[]): number[] {
	const total = bases.reduce((s, b) => s + b, 0);
	if (total <= 0 || bonus <= 0) return bases.map(() => 0);
	const exact = bases.map((b) => (bonus * b) / total);
	const shares = exact.map(Math.floor);
	let left = bonus - shares.reduce((s, x) => s + x, 0);
	const order = exact
		.map((x, i) => ({ i, rest: x - Math.floor(x) }))
		.sort((a, b) => b.rest - a.rest || a.i - b.i);
	for (const { i } of order) {
		if (left <= 0) break;
		shares[i]++;
		left--;
	}
	return shares;
}
