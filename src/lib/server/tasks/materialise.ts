/**
 * Deadlines, applied when someone looks. No scheduler.
 *
 * Runs at the top of every task read (the list, a task page, Home and
 * `GET /api/tasks`). Three passes, in this order, so a takeover that completes
 * is not then released:
 *
 *   1. a `taken` or `changes_requested` task past its due date becomes
 *      `overdue`, and `went_overdue` is set;
 *   2. an `overdue` task whose takeover request is 24 hours old moves to the
 *      person who asked (10% off the old assignee), or the request is dropped
 *      if that person is no longer an active member;
 *   3. an `overdue` task 48 hours past its due date with no request pending
 *      goes back to the list (10% off the old assignee).
 *
 * Each change is its own transaction with a conditional update, so two
 * requests applying the same deadline at once change it once, and a failure
 * on one task is logged without stopping the others or the page.
 */

import { db } from '$lib/server/db';
import { tasks, type Task } from '$lib/server/db/schema';
import { and, eq, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import { POLICY } from '$lib/policy';
import { apiLogger } from '$lib/server/logger';
import {
	chargePenaltyTx,
	handOverTx,
	sameAssignee,
	TaskError,
	transition,
	writeEvent,
	type Tx
} from '$lib/server/tasks/service';

const HOUR = 3_600_000;

export interface MaterialiseResult {
	overdue: number;
	takenOver: number;
	dropped: number;
	released: number;
}

function each(label: string, rows: Task[], apply: (tx: Tx, task: Task) => boolean): number {
	let changed = 0;
	for (const task of rows) {
		try {
			if (db.transaction((tx) => apply(tx, task))) changed++;
		} catch (err) {
			// A conflict means someone else applied it first: nothing to do.
			if (err instanceof TaskError && err.status === 409) continue;
			apiLogger.error({ err, taskId: task.id }, `Task deadline (${label}) failed`);
		}
	}
	return changed;
}

export function materialiseTaskDeadlines(now: Date = new Date()): MaterialiseResult {
	const result: MaterialiseResult = { overdue: 0, takenOver: 0, dropped: 0, released: 0 };

	// 1. Overdue at the due date.
	const late = db
		.select()
		.from(tasks)
		.where(and(inArray(tasks.state, ['taken', 'changes_requested']), lte(tasks.dueAt, now)))
		.all();
	result.overdue = each('overdue', late, (tx, task) => {
		transition(
			tx,
			task.id,
			[task.state],
			{ state: 'overdue', wentOverdue: true },
			now,
			and(sameAssignee(task.assigneeId), lte(tasks.dueAt, now))
		);
		writeEvent(tx, task.id, 'went_overdue', null, now);
		return true;
	});

	// 2. Takeover requests nobody answered.
	const answerBy = new Date(now.getTime() - POLICY.tasks.takeoverAnswerHours * HOUR);
	const unanswered = db
		.select()
		.from(tasks)
		.where(
			and(
				eq(tasks.state, 'overdue'),
				isNotNull(tasks.takeoverRequestedBy),
				lte(tasks.takeoverRequestedAt, answerBy)
			)
		)
		.all();
	for (const task of unanswered) {
		let dropped = false;
		const n = each('takeover', [task], (tx, t) => {
			dropped = handOverTx(tx, t, null, now, true).dropped;
			return true;
		});
		if (n > 0) {
			if (dropped) result.dropped++;
			else result.takenOver++;
		}
	}

	// 3. Back to the list 48 hours after the due date.
	const releaseBefore = new Date(now.getTime() - POLICY.tasks.releaseGraceHours * HOUR);
	const stale = db
		.select()
		.from(tasks)
		.where(
			and(
				eq(tasks.state, 'overdue'),
				isNull(tasks.takeoverRequestedBy),
				lte(tasks.dueAt, releaseBefore)
			)
		)
		.all();
	result.released = each('release', stale, (tx, task) => {
		const from = task.assigneeId;
		transition(
			tx,
			task.id,
			['overdue'],
			{
				state: 'open',
				assigneeId: null,
				takenAt: null,
				dueAt: null,
				submittedAt: null,
				bonusEarned: false,
				wentOverdue: false,
				takeoverRequestedBy: null,
				takeoverRequestedAt: null
			},
			now,
			and(isNull(tasks.takeoverRequestedBy), sameAssignee(from))
		);
		const eventId = writeEvent(tx, task.id, 'auto_released', null, now, { from });
		if (from) chargePenaltyTx(tx, task, from, eventId, null, now);
		return true;
	});

	return result;
}
