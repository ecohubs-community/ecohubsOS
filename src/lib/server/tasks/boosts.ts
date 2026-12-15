/**
 * ECO held on a task: paying it out, giving it back, and reading it.
 *
 * A boost is held while neither `paidAt` nor `refundedAt` is set. Both writers
 * claim a boost with a conditional update before any ECO moves, and the boost
 * row is the ledger source of everything that happens to it, so each boost is
 * settled once. No boost ever carries XP.
 *
 * Both run inside the caller's transaction, with the approval or the cancel.
 */

import { db } from '$lib/server/db';
import { taskBoosts, user as userTable, type Task } from '$lib/server/db/schema';
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { creditTx, type LedgerTx } from '$lib/server/ledger';

const held = and(isNull(taskBoosts.paidAt), isNull(taskBoosts.refundedAt));

type BoostedTask = Pick<Task, 'id' | 'title'>;

/** Pay every held boost, in full, to the person who finished the task. */
export function payBoostsTx(
	tx: LedgerTx,
	task: BoostedTask,
	doerId: string,
	actorId: string | null,
	now: Date
): void {
	const paid = tx
		.update(taskBoosts)
		.set({ paidAt: now })
		.where(and(eq(taskBoosts.taskId, task.id), held))
		.returning()
		.all();
	for (const b of paid) {
		creditTx(tx, doerId, {
			eco: b.eco,
			kind: 'boost_payout',
			source: { type: 'task_boost', id: b.id },
			actorId,
			reason: `Boost: ${task.title}`,
			at: now
		});
	}
}

/**
 * Give every held boost back to the person who placed it, and return how much
 * that was. A boost whose giver has left (or whose account is gone) stays held:
 * it still counts if the task is reopened.
 */
export function refundBoostsTx(
	tx: LedgerTx,
	task: BoostedTask,
	actorId: string | null,
	now: Date
): number {
	const here = tx
		.select({ id: userTable.id })
		.from(userTable)
		.where(or(isNull(userTable.membershipStatus), ne(userTable.membershipStatus, 'exited')));
	const refunded = tx
		.update(taskBoosts)
		.set({ refundedAt: now })
		.where(and(eq(taskBoosts.taskId, task.id), held, inArray(taskBoosts.userId, here)))
		.returning()
		.all();
	let total = 0;
	for (const b of refunded) {
		if (!b.userId) continue;
		creditTx(tx, b.userId, {
			eco: b.eco,
			kind: 'boost_refund',
			source: { type: 'task_boost', id: b.id },
			actorId,
			reason: `Boost returned: ${task.title}`,
			at: now
		});
		total += b.eco;
	}
	return total;
}

/** One person's boosts on one task, added up. */
export interface Booster {
	/** Null when the account is gone. */
	userId: string | null;
	eco: number;
}

/**
 * The boosts to show per task, in the order people first gave: what is held
 * while the task can still be finished, what was paid once it is done, and
 * nothing for a cancelled one.
 */
export function shownBoosts(
	rows: Pick<Task, 'id' | 'state' | 'completedAt'>[]
): Map<string, Booster[]> {
	const out = new Map<string, Booster[]>();
	const finished = new Map<string, boolean>();
	for (const t of rows) {
		if (t.state === 'cancelled' || (t.state === 'archived' && !t.completedAt)) continue;
		finished.set(t.id, t.state === 'done' || t.state === 'archived');
	}
	if (finished.size === 0) return out;
	for (const b of db
		.select()
		.from(taskBoosts)
		.where(and(inArray(taskBoosts.taskId, [...finished.keys()]), isNull(taskBoosts.refundedAt)))
		.orderBy(asc(taskBoosts.createdAt), asc(sql`rowid`))
		.all()) {
		if ((b.paidAt !== null) !== finished.get(b.taskId)) continue;
		const list = out.get(b.taskId) ?? [];
		const same = list.find((x) => x.userId !== null && x.userId === b.userId);
		if (same) same.eco += b.eco;
		else list.push({ userId: b.userId, eco: b.eco });
		out.set(b.taskId, list);
	}
	return out;
}

export function boostTotal(boosts: readonly { eco: number }[]): number {
	return boosts.reduce((sum, b) => sum + b.eco, 0);
}
