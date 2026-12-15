/**
 * The task board's lifecycle: one function per action.
 *
 * Every action follows the same shape, inside one synchronous better-sqlite3
 * transaction:
 *
 *   1. read the viewer (groups, status, level, tasks in progress) and the task
 *      from the database, never from the session;
 *   2. ask `availableActions` whether the viewer may do this, the same function
 *      the page draws its buttons from;
 *   3. apply the change as a conditional `UPDATE … WHERE id = ? AND state IN …`
 *      (see {@link transition}), so a stale read or a second process cannot
 *      move a task twice;
 *   4. write the `task_events` row, and any ledger write, whose source is that
 *      event — so an event pays at most once.
 *
 * Promotion, participation and Discord run after the commit and can never fail
 * the action.
 */

import { db } from '$lib/server/db';
import {
	taskBoosts,
	taskComments,
	taskDependencies,
	taskEvents,
	taskGroups,
	taskProofs,
	taskReviews,
	tasks,
	user as userTable,
	type Task
} from '$lib/server/db/schema';
import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import {
	creditTx,
	debitTx,
	InsufficientBalanceError,
	promoteAfterCredit,
	spendTx,
	type LedgerResult,
	type LedgerTx
} from '$lib/server/ledger';
import { recordParticipation } from '$lib/server/participation';
import { apiLogger } from '$lib/server/logger';
import { payBoostsTx, refundBoostsTx } from '$lib/server/tasks/boosts';
import { announceFinished, announceNew } from '$lib/server/tasks/discord';
import { KEY_REUSED, requestKey } from '$lib/server/request-key';
import { can, parseGroupsJson, POLICY, xpFromEco, type MembershipStatus } from '$lib/policy';
import { getLevel } from '$lib/utils/balances.utils';
import {
	availableActions,
	canPostSteps,
	type BlockedReason,
	type TaskAction,
	type TaskForActions,
	type Viewer
} from '$lib/tasks/actions';
import { bonusShares, groupBonusFor, penaltyFor, taskPayout } from '$lib/tasks/payout';
import { getSize } from '$lib/tasks/sizes';
import { HELD_STATES, IN_PROGRESS_STATES, type TaskState } from '$lib/tasks/types';
import {
	validateComment,
	validateGroupFields,
	validateNote,
	validateProofFields,
	validateTaskFields,
	type FieldErrors,
	type ProofInput
} from '$lib/tasks/validation';

export type Tx = LedgerTx;

const DAY = 86_400_000;

export const CONFLICT = 'Someone else just changed this task. Reload to see where it stands.';

/** A refusal with a member-facing message. Thrown inside a transaction, it rolls it back. */
export class TaskError extends Error {
	constructor(
		readonly status: 400 | 403 | 404 | 409,
		message: string,
		readonly fields: FieldErrors = {}
	) {
		super(message);
		this.name = 'TaskError';
	}
}

/** Things to do once the transaction has committed. */
interface After {
	credits: LedgerResult[];
	participants: string[];
	finished: string[];
}

function newAfter(): After {
	return { credits: [], participants: [], finished: [] };
}

function runAfter(after: After): void {
	for (const c of after.credits) void promoteAfterCredit(c);
	for (const id of new Set(after.participants)) void recordParticipation(id, 'task');
	for (const id of after.finished) {
		announceFinished(id).catch((err) =>
			apiLogger.warn({ err, taskId: id }, 'Task Discord post failed')
		);
	}
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const IN_PROGRESS: TaskState[] = [...IN_PROGRESS_STATES];

/** A dependency is settled once it is done, cancelled, or archived after either. */
const SETTLED: TaskState[] = ['done', 'cancelled', 'archived'];

export function loadViewer(tx: Tx, userId: string): Viewer {
	const row = tx
		.select({
			id: userTable.id,
			groups: userTable.groups,
			status: userTable.membershipStatus,
			xp: userTable.xp
		})
		.from(userTable)
		.where(eq(userTable.id, userId))
		.get();
	if (!row) throw new TaskError(403, 'Sign in again to continue.');
	const held = tx
		.select({ n: sql<number>`count(*)` })
		.from(tasks)
		.where(and(eq(tasks.assigneeId, userId), inArray(tasks.state, IN_PROGRESS)))
		.get();
	return {
		id: row.id,
		groups: parseGroupsJson(row.groups),
		status: (row.status ?? 'active') as MembershipStatus,
		level: getLevel(row.xp ?? 0),
		inProgress: held?.n ?? 0
	};
}

function loadTask(tx: Tx, taskId: string): Task {
	const row = tx.select().from(tasks).where(eq(tasks.id, taskId)).get();
	if (!row) throw new TaskError(404, 'This task does not exist.');
	return row;
}

/** Whether any "Starts after" step of this task is not settled yet. */
export function isWaiting(tx: Tx, taskId: string): boolean {
	const row = tx
		.select({ n: sql<number>`count(*)` })
		.from(taskDependencies)
		.innerJoin(tasks, eq(tasks.id, taskDependencies.dependsOnTaskId))
		.where(
			and(
				eq(taskDependencies.taskId, taskId),
				sql`${tasks.state} NOT IN (${sql.join(
					SETTLED.map((s) => sql`${s}`),
					sql`, `
				)})`
			)
		)
		.get();
	return (row?.n ?? 0) > 0;
}

/** Of these in-review tasks, the ones whose latest work this viewer already checked. */
/** The latest work sent in for each of these tasks, in one read (same order as `latestProofId`). */
export function latestProofs(
	tx: Tx,
	taskIds: string[]
): Map<string, { id: string; createdAt: Date }> {
	const latest = new Map<string, { id: string; createdAt: Date }>();
	if (taskIds.length === 0) return latest;
	for (const p of tx
		.select({ id: taskProofs.id, taskId: taskProofs.taskId, createdAt: taskProofs.createdAt })
		.from(taskProofs)
		.where(inArray(taskProofs.taskId, taskIds))
		.orderBy(asc(taskProofs.createdAt), asc(sql`rowid`))
		.all())
		latest.set(p.taskId, { id: p.id, createdAt: p.createdAt });
	return latest;
}

export function reviewedLatest(
	tx: Tx,
	viewerId: string,
	taskIds: string[],
	latest = latestProofs(tx, taskIds)
): Set<string> {
	const done = new Set<string>();
	if (latest.size === 0) return done;
	const mine = new Set(
		tx
			.select({ proofId: taskReviews.proofId })
			.from(taskReviews)
			.where(
				and(
					eq(taskReviews.reviewerId, viewerId),
					inArray(
						taskReviews.proofId,
						[...latest.values()].map((p) => p.id)
					)
				)
			)
			.all()
			.map((r) => r.proofId)
	);
	for (const [taskId, proof] of latest) if (mine.has(proof.id)) done.add(taskId);
	return done;
}

export function factsFor(tx: Tx, task: Task, viewerId: string): TaskForActions {
	return {
		state: task.state,
		whoCanTake: task.whoCanTake,
		creatorId: task.creatorId,
		assigneeId: task.assigneeId,
		takeoverRequestedBy: task.takeoverRequestedBy,
		waiting: task.state === 'open' && task.groupId !== null && isWaiting(tx, task.id),
		reviewed: task.state === 'in_review' && reviewedLatest(tx, viewerId, [task.id]).has(task.id),
		doerLeft:
			task.state === 'done' &&
			task.assigneeId !== null &&
			statusOf(tx, task.assigneeId) === 'exited'
	};
}

function statusOf(tx: Tx, userId: string): MembershipStatus | null {
	const row = tx
		.select({ status: userTable.membershipStatus })
		.from(userTable)
		.where(eq(userTable.id, userId))
		.get();
	return (row?.status as MembershipStatus | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Guarding and transitions
// ---------------------------------------------------------------------------

/** The states each action applies to. Outside them a refusal is a conflict, not a permission problem. */
const ACTION_STATES: Record<TaskAction, readonly TaskState[]> = {
	take: ['open'],
	submit: IN_PROGRESS,
	give_back: IN_PROGRESS,
	request_takeover: ['overdue'],
	keep: ['overdue'],
	hand_over: ['overdue'],
	approve: ['in_review'],
	request_changes: ['in_review'],
	approve_anyway: ['in_review', 'changes_requested'],
	release: IN_PROGRESS,
	cancel: ['open', 'taken', 'overdue', 'in_review', 'changes_requested'],
	reopen: ['cancelled'],
	archive: ['done', 'cancelled'],
	edit: ['open', 'taken', 'overdue', 'in_review', 'changes_requested'],
	comment: [
		'open',
		'taken',
		'overdue',
		'in_review',
		'changes_requested',
		'done',
		'cancelled',
		'archived'
	],
	boost: ['open', ...IN_PROGRESS],
	thank: ['done']
};

const BLOCKED_MESSAGE: Record<BlockedReason, string> = {
	waiting: 'This step starts once the steps before it are finished.',
	level: 'This task is for a higher level.',
	role: 'This task is for stewards.',
	full: `You're already doing ${POLICY.tasks.maxInProgress} tasks. Finish one or give one back first.`,
	trial_late: 'Members can offer to take over a late task.'
};

function refusal(
	action: TaskAction,
	task: Task,
	facts: TaskForActions,
	blocked: BlockedReason | null,
	viewer: Viewer
): TaskError {
	const view = can('task.view', viewer);
	if (!view.allowed) return new TaskError(403, view.message);
	if (action === 'boost') {
		if (!ACTION_STATES.boost.includes(task.state))
			return new TaskError(409, "This task can't be boosted right now.");
		if (task.assigneeId === viewer.id)
			return new TaskError(403, "You can't boost a task you're doing yourself.");
	}
	if (!ACTION_STATES[action].includes(task.state)) {
		return new TaskError(409, action === 'take' ? 'Someone else just took this task.' : CONFLICT);
	}
	if (facts.reviewed && (action === 'approve' || action === 'request_changes')) {
		return new TaskError(409, 'You already checked this work.');
	}
	if (blocked && (action === 'take' || action === 'request_takeover')) {
		return new TaskError(403, BLOCKED_MESSAGE[blocked]);
	}
	if ((action === 'keep' || action === 'hand_over') && task.takeoverRequestedBy === null) {
		return new TaskError(409, CONFLICT);
	}
	return new TaskError(403, "You can't do that with this task.");
}

interface Ctx {
	tx: Tx;
	task: Task;
	viewer: Viewer;
	after: After;
	now: Date;
}

/** Load, check `availableActions`, then run `body` — all in one transaction. */
function act<T>(
	action: TaskAction,
	actorId: string,
	taskId: string,
	now: Date,
	body: (ctx: Ctx) => T
): T {
	const after = newAfter();
	const result = db.transaction((tx) => {
		const viewer = loadViewer(tx, actorId);
		const task = loadTask(tx, taskId);
		const facts = factsFor(tx, task, actorId);
		const { actions, blocked } = availableActions(facts, viewer);
		if (!actions.has(action)) throw refusal(action, task, facts, blocked, viewer);
		return body({ tx, task, viewer, after, now });
	});
	runAfter(after);
	return result;
}

/**
 * Move a task from one of `from` to a new state, or throw a conflict. The
 * WHERE clause carries the expected state (and whatever else the action relies
 * on), so the update only lands if the row still looks as it did when read.
 */
export function transition(
	tx: Tx,
	taskId: string,
	from: readonly TaskState[],
	set: Partial<typeof tasks.$inferInsert>,
	now: Date,
	extra?: SQL,
	conflictMessage = CONFLICT
): Task {
	const row = tx
		.update(tasks)
		.set({ ...set, updatedAt: now })
		.where(and(eq(tasks.id, taskId), inArray(tasks.state, [...from]), extra))
		.returning()
		.get();
	if (!row) throw new TaskError(409, conflictMessage);
	return row;
}

export function writeEvent(
	tx: Tx,
	taskId: string,
	action: string,
	actorId: string | null,
	now: Date,
	metadata?: Record<string, unknown>
): string {
	const [row] = tx
		.insert(taskEvents)
		.values({
			taskId,
			action,
			actorId,
			metadata: metadata ? JSON.stringify(metadata) : null,
			createdAt: now
		})
		.returning({ id: taskEvents.id })
		.all();
	return row.id;
}

/** Fields that put a task back on the list for the next person. */
function backToList() {
	return {
		state: 'open' as const,
		assigneeId: null,
		takenAt: null,
		dueAt: null,
		submittedAt: null,
		bonusEarned: false,
		wentOverdue: false,
		takeoverRequestedBy: null,
		takeoverRequestedAt: null
	};
}

/** WHERE the assignee is still who we read, null included (imported tasks may have none). */
export function sameAssignee(id: string | null): SQL {
	return id === null ? isNull(tasks.assigneeId) : eq(tasks.assigneeId, id);
}

function days(now: Date, n: number): Date {
	return new Date(now.getTime() + n * DAY);
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/** 10% of the base off the old assignee, sourced from the event. Never below zero. */
export function chargePenaltyTx(
	tx: Tx,
	task: Pick<Task, 'title' | 'rewardEco'>,
	userId: string,
	eventId: string,
	actorId: string | null,
	now: Date
): void {
	const eco = penaltyFor(task.rewardEco);
	if (eco <= 0) return;
	debitTx(tx, userId, {
		eco,
		kind: 'task_penalty',
		source: { type: 'task_event', id: eventId },
		actorId,
		reason: `Late: ${task.title}`,
		at: now
	});
}

/**
 * Pay the assignee for an approved task: the task's own ECO and XP as one
 * credit, then every boost in full. When nobody can be paid (no assignee, or
 * their membership has ended) the boosts go back to the people who gave them.
 */
function payTx(
	tx: Tx,
	task: Task,
	eventId: string,
	reviewerId: string,
	now: Date,
	after: After
): void {
	if (!task.assigneeId || statusOf(tx, task.assigneeId) === 'exited') {
		refundBoostsTx(tx, task, reviewerId, now);
		return;
	}
	payBoostsTx(tx, task, task.assigneeId, reviewerId, now);
	const pay = taskPayout({
		base: task.rewardEco,
		bonusEarned: task.bonusEarned,
		wentOverdue: task.wentOverdue
	});
	if (pay.eco <= 0 && pay.xp <= 0) return;
	after.credits.push(
		creditTx(tx, task.assigneeId, {
			eco: pay.eco,
			xp: pay.xp,
			kind: 'task_reward',
			source: { type: 'task_event', id: eventId },
			actorId: reviewerId,
			reason: task.title,
			at: now
		})
	);
}

/**
 * Pay the finishing bonus once every step of the group is settled and at
 * least one is done. Shares split the bonus by base ECO over all steps;
 * each person who did a done step gets one credit for their shares, sourced
 * from the group so it lands at most once per person.
 */
export function settleGroupTx(
	tx: Tx,
	groupId: string,
	actorId: string | null,
	now: Date,
	after: After
): void {
	const group = tx.select().from(taskGroups).where(eq(taskGroups.id, groupId)).get();
	if (!group || group.bonusEco <= 0) return;
	const steps = tx
		.select()
		.from(tasks)
		.where(eq(tasks.groupId, groupId))
		.orderBy(asc(tasks.stepIndex))
		.all();
	if (steps.some((s) => !SETTLED.includes(s.state))) return;

	const isDone = (s: Task) =>
		s.state === 'done' || (s.state === 'archived' && s.completedAt !== null);
	if (!steps.some(isDone)) return;

	const shares = bonusShares(
		group.bonusEco,
		steps.map((s) => s.rewardEco)
	);
	const perPerson = new Map<string, { eco: number; xp: number }>();
	steps.forEach((s, i) => {
		if (!isDone(s) || !s.assigneeId || shares[i] <= 0) return;
		const t = perPerson.get(s.assigneeId) ?? { eco: 0, xp: 0 };
		t.eco += shares[i];
		t.xp += xpFromEco(shares[i]);
		perPerson.set(s.assigneeId, t);
	});

	for (const [userId, t] of perPerson) {
		if (statusOf(tx, userId) === 'exited') continue;
		after.credits.push(
			creditTx(tx, userId, {
				eco: t.eco,
				xp: t.xp,
				kind: 'group_bonus',
				source: { type: 'task_group', id: groupId },
				actorId,
				reason: `All steps done: ${group.title}`,
				at: now
			})
		);
	}
}

// ---------------------------------------------------------------------------
// Creating and editing
// ---------------------------------------------------------------------------

export interface Created {
	taskIds: string[];
	groupId: string | null;
}

function viewerFor(userId: string): Viewer {
	return db.transaction((tx) => loadViewer(tx, userId));
}

/** Post one task, or a task with 2–15 steps (`raw.steps`). */
export function createTask(
	actorId: string,
	raw: Record<string, unknown>,
	now = new Date()
): Created {
	const viewer = viewerFor(actorId);
	const createCheck = can('task.create', viewer);
	if (!createCheck.allowed) throw new TaskError(403, createCheck.message);

	const isGroup = Array.isArray(raw.steps);
	if (isGroup && !canPostSteps(viewer)) {
		throw new TaskError(
			403,
			`Tasks with steps open at Level ${POLICY.levels.steps}, or for stewards.`
		);
	}

	const created = db.transaction((tx): Created => {
		if (!isGroup) {
			const { value, errors } = validateTaskFields(raw);
			if (!value) throw new TaskError(400, 'Some fields need another look.', errors);
			const [row] = tx
				.insert(tasks)
				.values({
					title: value.title,
					descriptionMd: value.descriptionMd,
					deliverable: value.deliverable,
					size: value.size,
					rewardEco: getSize(value.size).eco,
					whoCanTake: value.whoCanTake,
					creatorId: actorId,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: tasks.id })
				.all();
			writeEvent(tx, row.id, 'created', actorId, now);
			return { taskIds: [row.id], groupId: null };
		}

		const { value, errors } = validateGroupFields(raw);
		if (!value) throw new TaskError(400, 'Some fields need another look.', errors);
		const bases = value.steps.map((s) => getSize(s.size).eco);
		const [group] = tx
			.insert(taskGroups)
			.values({
				title: value.title,
				bonusEco: groupBonusFor(bases),
				createdBy: actorId,
				createdAt: now
			})
			.returning({ id: taskGroups.id })
			.all();
		const ids: string[] = [];
		value.steps.forEach((step, i) => {
			const [row] = tx
				.insert(tasks)
				.values({
					groupId: group.id,
					stepIndex: i,
					title: step.title,
					descriptionMd: step.descriptionMd,
					deliverable: step.deliverable,
					size: step.size,
					rewardEco: bases[i],
					whoCanTake: step.whoCanTake,
					creatorId: actorId,
					createdAt: now,
					updatedAt: now
				})
				.returning({ id: tasks.id })
				.all();
			ids.push(row.id);
			for (const dep of step.startsAfter) {
				tx.insert(taskDependencies).values({ taskId: row.id, dependsOnTaskId: ids[dep] }).run();
			}
			writeEvent(tx, row.id, 'created', actorId, now);
		});
		return { taskIds: ids, groupId: group.id };
	});

	announceNew(created).catch((err) => apiLogger.warn({ err }, 'Task Discord post failed'));
	return created;
}

/** Change a task's text, size or audience. Size only while nobody holds it. */
export function editTask(
	actorId: string,
	taskId: string,
	raw: Record<string, unknown>,
	now = new Date()
): Task {
	return act('edit', actorId, taskId, now, ({ tx, task }) => {
		const { value, errors } = validateTaskFields({
			title: task.title,
			descriptionMd: task.descriptionMd,
			deliverable: task.deliverable,
			size: task.size,
			whoCanTake: task.whoCanTake,
			...raw
		});
		if (!value) throw new TaskError(400, 'Some fields need another look.', errors);
		const sizeChanged = value.size !== task.size;
		const sizeEditable = task.state === 'open' && task.assigneeId === null;
		if (sizeChanged && !sizeEditable) {
			throw new TaskError(400, 'The size is fixed once someone has taken the task.', {
				size: 'The size is fixed once someone has taken the task.'
			});
		}
		const changed = (
			['title', 'descriptionMd', 'deliverable', 'size', 'whoCanTake'] as const
		).filter((k) => value[k] !== task[k]);
		const row = transition(
			tx,
			task.id,
			[task.state],
			{
				title: value.title,
				descriptionMd: value.descriptionMd,
				deliverable: value.deliverable,
				whoCanTake: value.whoCanTake,
				...(sizeChanged ? { size: value.size, rewardEco: getSize(value.size).eco } : {})
			},
			now,
			sameAssignee(task.assigneeId)
		);
		if (sizeChanged && task.groupId) refreshGroupBonusTx(tx, task.groupId);
		if (changed.length > 0) writeEvent(tx, task.id, 'edited', actorId, now, { fields: changed });
		return row;
	});
}

/**
 * The finishing bonus follows the step sizes until a step is done; after that
 * the bonus people worked toward stays as it was.
 */
function refreshGroupBonusTx(tx: Tx, groupId: string): void {
	const steps = tx
		.select({ rewardEco: tasks.rewardEco, state: tasks.state })
		.from(tasks)
		.where(eq(tasks.groupId, groupId))
		.all();
	if (steps.some((s) => s.state === 'done' || s.state === 'archived')) return;
	tx.update(taskGroups)
		.set({ bonusEco: groupBonusFor(steps.map((s) => s.rewardEco)) })
		.where(eq(taskGroups.id, groupId))
		.run();
}

// ---------------------------------------------------------------------------
// The doer's actions
// ---------------------------------------------------------------------------

export function takeTask(actorId: string, taskId: string, now = new Date()): Task {
	return act('take', actorId, taskId, now, ({ tx, task, after }) => {
		const row = transition(
			tx,
			task.id,
			['open'],
			{
				state: 'taken',
				assigneeId: actorId,
				takenAt: now,
				dueAt: days(now, POLICY.tasks.daysToFinish),
				submittedAt: null,
				bonusEarned: false,
				takeoverRequestedBy: null,
				takeoverRequestedAt: null
			},
			now,
			isNull(tasks.assigneeId),
			'Someone else just took this task.'
		);
		writeEvent(tx, task.id, 'taken', actorId, now);
		after.participants.push(actorId);
		return row;
	});
}

/**
 * Send in work. Image names must already be stored under this task; the
 * caller checks storage (which is async) and passes the names it found.
 */
export function submitWork(
	actorId: string,
	taskId: string,
	proof: ProofInput,
	now = new Date()
): Task {
	return act('submit', actorId, taskId, now, ({ tx, task, after }) => {
		const first = task.submittedAt === null;
		const onTime =
			first && task.dueAt !== null && now.getTime() <= task.dueAt.getTime() && !task.wentOverdue;
		const row = transition(
			tx,
			task.id,
			IN_PROGRESS,
			{
				state: 'in_review',
				submittedAt: task.submittedAt ?? now,
				bonusEarned: first ? onTime : task.bonusEarned,
				takeoverRequestedBy: null,
				takeoverRequestedAt: null
			},
			now,
			eq(tasks.assigneeId, actorId)
		);
		const [p] = tx
			.insert(taskProofs)
			.values({
				taskId: task.id,
				submittedBy: actorId,
				bodyMd: proof.bodyMd,
				links: JSON.stringify(proof.links),
				images: JSON.stringify(proof.images),
				createdAt: now
			})
			.returning({ id: taskProofs.id })
			.all();
		writeEvent(tx, task.id, 'submitted', actorId, now, { proofId: p.id });
		after.participants.push(actorId);
		return row;
	});
}

/** Parse and check a proof's fields; the route then checks image storage. */
export function parseProof(raw: Record<string, unknown>): ProofInput {
	const { value, errors } = validateProofFields(raw);
	if (!value) throw new TaskError(400, Object.values(errors)[0] ?? 'Check what you sent.', errors);
	return value;
}

export function giveBack(actorId: string, taskId: string, now = new Date()): Task {
	return act('give_back', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(
			tx,
			task.id,
			IN_PROGRESS,
			backToList(),
			now,
			and(eq(tasks.assigneeId, actorId), isNull(tasks.takeoverRequestedBy))
		);
		const late = task.state === 'overdue';
		const eventId = writeEvent(
			tx,
			task.id,
			'given_back',
			actorId,
			now,
			late ? { late: true } : undefined
		);
		if (late) chargePenaltyTx(tx, task, actorId, eventId, actorId, now);
		return row;
	});
}

export function requestTakeover(actorId: string, taskId: string, now = new Date()): Task {
	return act('request_takeover', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(
			tx,
			task.id,
			['overdue'],
			{ takeoverRequestedBy: actorId, takeoverRequestedAt: now },
			now,
			and(isNull(tasks.takeoverRequestedBy), sameAssignee(task.assigneeId))
		);
		writeEvent(tx, task.id, 'takeover_requested', actorId, now);
		return row;
	});
}

export function keepTask(actorId: string, taskId: string, now = new Date()): Task {
	return act('keep', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(
			tx,
			task.id,
			['overdue'],
			{
				state: 'taken',
				dueAt: days(now, POLICY.tasks.keepDays),
				takeoverRequestedBy: null,
				takeoverRequestedAt: null
			},
			now,
			eq(tasks.assigneeId, actorId)
		);
		writeEvent(tx, task.id, 'kept', actorId, now, { requester: task.takeoverRequestedBy });
		return row;
	});
}

/**
 * Move the task to the person who asked, or drop the request if their
 * membership is no longer active. Shared by "Hand it over" and the 24-hour
 * timeout; only the timeout charges the penalty.
 */
export function handOverTx(
	tx: Tx,
	task: Task,
	actorId: string | null,
	now: Date,
	timedOut: boolean
): { task: Task; dropped: boolean } {
	const requester = task.takeoverRequestedBy;
	const from = task.assigneeId;
	if (!requester || !from) throw new TaskError(409, CONFLICT);
	const guard = and(eq(tasks.assigneeId, from), eq(tasks.takeoverRequestedBy, requester));

	if (statusOf(tx, requester) !== 'active') {
		const row = transition(
			tx,
			task.id,
			['overdue'],
			{ takeoverRequestedBy: null, takeoverRequestedAt: null },
			now,
			guard
		);
		writeEvent(tx, task.id, 'takeover_dropped', actorId, now, { requester });
		return { task: row, dropped: true };
	}

	const row = transition(
		tx,
		task.id,
		['overdue'],
		{
			state: 'taken',
			assigneeId: requester,
			takenAt: now,
			dueAt: days(now, POLICY.tasks.daysToFinish),
			submittedAt: null,
			bonusEarned: false,
			takeoverRequestedBy: null,
			takeoverRequestedAt: null
		},
		now,
		guard
	);
	const eventId = writeEvent(tx, task.id, timedOut ? 'taken_over' : 'handed_over', actorId, now, {
		from,
		to: requester
	});
	if (timedOut) chargePenaltyTx(tx, task, from, eventId, null, now);
	return { task: row, dropped: false };
}

export function handOver(
	actorId: string,
	taskId: string,
	now = new Date()
): { task: Task; dropped: boolean } {
	return act('hand_over', actorId, taskId, now, ({ tx, task, after }) => {
		const result = handOverTx(tx, task, actorId, now, false);
		if (!result.dropped && task.takeoverRequestedBy)
			after.participants.push(task.takeoverRequestedBy);
		return result;
	});
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

function latestProofId(tx: Tx, taskId: string): string {
	const row = tx
		.select({ id: taskProofs.id })
		.from(taskProofs)
		.where(eq(taskProofs.taskId, taskId))
		.orderBy(desc(taskProofs.createdAt), desc(sql`rowid`))
		.limit(1)
		.get();
	if (!row) throw new TaskError(409, 'Nothing has been sent in for this task yet.');
	return row.id;
}

function finishTx(ctx: Ctx, proofId: string, override: boolean): Task {
	const { tx, task, viewer, now, after } = ctx;
	const row = transition(
		tx,
		task.id,
		override ? ['in_review', 'changes_requested'] : ['in_review'],
		{ state: 'done', completedAt: now, takeoverRequestedBy: null, takeoverRequestedAt: null },
		now,
		sameAssignee(task.assigneeId)
	);
	const eventId = writeEvent(tx, task.id, 'approved', viewer.id, now, {
		proofId,
		...(override ? { override: true } : {})
	});
	payTx(tx, row, eventId, viewer.id, now, after);
	if (row.groupId) settleGroupTx(tx, row.groupId, viewer.id, now, after);
	after.participants.push(viewer.id);
	after.finished.push(task.id);
	return row;
}

export function approveTask(
	actorId: string,
	taskId: string,
	rawNote: unknown,
	now = new Date()
): Task {
	const { value: note, error } = validateNote(rawNote, false);
	if (error) throw new TaskError(400, error, { note: error });
	return act('approve', actorId, taskId, now, (ctx) => {
		const { tx, task } = ctx;
		const proofId = latestProofId(tx, task.id);
		const inserted = tx
			.insert(taskReviews)
			.values({
				taskId: task.id,
				proofId,
				reviewerId: actorId,
				decision: 'approve',
				note,
				createdAt: now
			})
			.onConflictDoNothing()
			.returning({ id: taskReviews.id })
			.all();
		if (inserted.length === 0) throw new TaskError(409, 'You already checked this work.');

		const approvals = tx
			.select({ n: sql<number>`count(*)` })
			.from(taskReviews)
			.where(and(eq(taskReviews.proofId, proofId), eq(taskReviews.decision, 'approve')))
			.get();
		if ((approvals?.n ?? 0) < task.reviewsRequired) {
			writeEvent(tx, task.id, 'review_approved', actorId, now, { proofId });
			ctx.after.participants.push(actorId);
			return task;
		}
		return finishTx(ctx, proofId, false);
	});
}

export function requestChanges(
	actorId: string,
	taskId: string,
	rawNote: unknown,
	now = new Date()
): Task {
	const { value: note, error } = validateNote(rawNote, true);
	if (error || !note)
		throw new TaskError(400, error ?? 'Say what needs changing.', { note: error ?? '' });
	return act('request_changes', actorId, taskId, now, ({ tx, task, after }) => {
		const proofId = latestProofId(tx, task.id);
		const inserted = tx
			.insert(taskReviews)
			.values({
				taskId: task.id,
				proofId,
				reviewerId: actorId,
				decision: 'changes',
				note,
				createdAt: now
			})
			.onConflictDoNothing()
			.returning({ id: taskReviews.id })
			.all();
		if (inserted.length === 0) throw new TaskError(409, 'You already checked this work.');
		const row = transition(
			tx,
			task.id,
			['in_review'],
			{ state: 'changes_requested', dueAt: days(now, POLICY.tasks.daysToFinish) },
			now
		);
		writeEvent(tx, task.id, 'changes_requested', actorId, now, { proofId });
		after.participants.push(actorId);
		return row;
	});
}

/** A steward approves work in review or after changes were asked for, replacing their own earlier decision. */
export function approveAnyway(
	actorId: string,
	taskId: string,
	rawNote: unknown,
	now = new Date()
): Task {
	const { value: note, error } = validateNote(rawNote, false);
	if (error) throw new TaskError(400, error, { note: error });
	return act('approve_anyway', actorId, taskId, now, (ctx) => {
		const { tx, task } = ctx;
		const proofId = latestProofId(tx, task.id);
		tx.insert(taskReviews)
			.values({
				taskId: task.id,
				proofId,
				reviewerId: actorId,
				decision: 'approve',
				note,
				createdAt: now
			})
			.onConflictDoUpdate({
				target: [taskReviews.proofId, taskReviews.reviewerId],
				set: { decision: 'approve', note, createdAt: now }
			})
			.run();
		return finishTx(ctx, proofId, true);
	});
}

// ---------------------------------------------------------------------------
// Stewards and creators
// ---------------------------------------------------------------------------

export function releaseTask(actorId: string, taskId: string, now = new Date()): Task {
	return act('release', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(
			tx,
			task.id,
			IN_PROGRESS,
			backToList(),
			now,
			sameAssignee(task.assigneeId)
		);
		writeEvent(tx, task.id, 'released', actorId, now, { from: task.assigneeId });
		return row;
	});
}

export function cancelTask(
	actorId: string,
	taskId: string,
	rawReason: unknown,
	now = new Date()
): Task {
	const reason = typeof rawReason === 'string' ? rawReason.trim().slice(0, 500) || null : null;
	return act('cancel', actorId, taskId, now, ({ tx, task, viewer, after }) => {
		const byCreator = task.creatorId === actorId && !can('task.manage', viewer).allowed;
		const row = transition(
			tx,
			task.id,
			byCreator ? ['open'] : ACTION_STATES.cancel,
			{
				state: 'cancelled',
				assigneeId: null,
				takeoverRequestedBy: null,
				takeoverRequestedAt: null
			},
			now,
			byCreator ? isNull(tasks.assigneeId) : undefined
		);
		const boostsReturned = refundBoostsTx(tx, task, actorId, now);
		writeEvent(tx, task.id, 'cancelled', actorId, now, {
			reason,
			byCreator: task.creatorId === actorId,
			from: task.assigneeId,
			...(boostsReturned > 0 ? { boostsReturned } : {})
		});
		if (row.groupId) settleGroupTx(tx, row.groupId, actorId, now, after);
		return row;
	});
}

export function reopenTask(actorId: string, taskId: string, now = new Date()): Task {
	return act('reopen', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(tx, task.id, ['cancelled'], backToList(), now);
		writeEvent(tx, task.id, 'reopened', actorId, now);
		return row;
	});
}

export function archiveTask(actorId: string, taskId: string, now = new Date()): Task {
	return act('archive', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(
			tx,
			task.id,
			['done', 'cancelled'],
			{ state: 'archived', archivedAt: now },
			now
		);
		writeEvent(tx, task.id, 'archived', actorId, now, { from: task.state });
		return row;
	});
}

/**
 * Put some of your own ECO on a task, on top of its reward. It leaves the
 * balance now and is held until the task is approved or cancelled. `rawKey`
 * makes a repeated request harmless (see `$lib/server/request-key.ts`).
 */
export function boostTask(
	actorId: string,
	taskId: string,
	rawEco: unknown,
	rawKey: unknown,
	now = new Date()
): Task {
	const eco = POLICY.boosts.amounts.find((a) => a === rawEco);
	if (eco === undefined) throw new TaskError(400, 'Pick one of the amounts.');
	const id = requestKey(rawKey);
	// Before the action is checked: the task may have moved on since the first
	// request (sent in, finished), and the answer is still "it went through".
	const repeated = db.transaction((tx) => {
		const before = tx.select().from(taskBoosts).where(eq(taskBoosts.id, id)).get();
		if (!before) return null;
		if (before.userId !== actorId || before.taskId !== taskId || before.eco !== eco)
			throw new TaskError(409, KEY_REUSED);
		return loadTask(tx, taskId);
	});
	if (repeated) return repeated;
	return act('boost', actorId, taskId, now, ({ tx, task }) => {
		const row = transition(tx, task.id, [task.state], {}, now, sameAssignee(task.assigneeId));
		tx.insert(taskBoosts)
			.values({ id, taskId: task.id, userId: actorId, eco, createdAt: now })
			.run();
		try {
			spendTx(tx, actorId, {
				eco,
				kind: 'boost',
				source: { type: 'task_boost', id },
				actorId,
				reason: `Boost: ${task.title}`,
				at: now
			});
		} catch (err) {
			if (err instanceof InsufficientBalanceError) throw new TaskError(409, err.memberMessage);
			throw err;
		}
		writeEvent(tx, task.id, 'boosted', actorId, now, { eco });
		return row;
	});
}

export function addComment(
	actorId: string,
	taskId: string,
	rawBody: unknown,
	now = new Date()
): string {
	const { value, error } = validateComment(rawBody);
	if (!value) throw new TaskError(400, error ?? 'Write something first.', { body: error ?? '' });
	return act('comment', actorId, taskId, now, ({ tx, task, after }) => {
		const [row] = tx
			.insert(taskComments)
			.values({ taskId: task.id, userId: actorId, bodyMd: value, createdAt: now })
			.returning({ id: taskComments.id })
			.all();
		after.participants.push(actorId);
		return row.id;
	});
}

// ---------------------------------------------------------------------------
// Membership exit
// ---------------------------------------------------------------------------

/**
 * Put back every task a member holds, without penalty, inside the exit's
 * transaction and before their balances are zeroed. Takeover requests they
 * made are dropped too.
 */
export function releaseHeldTasksTx(
	tx: Tx,
	userId: string,
	actorId: string | null,
	now: Date
): number {
	const held = tx
		.select({ id: tasks.id, state: tasks.state })
		.from(tasks)
		.where(and(eq(tasks.assigneeId, userId), inArray(tasks.state, [...HELD_STATES])))
		.all();
	for (const t of held) {
		transition(tx, t.id, [t.state], backToList(), now, eq(tasks.assigneeId, userId));
		writeEvent(tx, t.id, 'released', actorId, now, { from: userId, reason: 'exit' });
	}
	const asked = tx
		.select({ id: tasks.id })
		.from(tasks)
		.where(eq(tasks.takeoverRequestedBy, userId))
		.all();
	for (const t of asked) {
		tx.update(tasks)
			.set({ takeoverRequestedBy: null, takeoverRequestedAt: null, updatedAt: now })
			.where(and(eq(tasks.id, t.id), eq(tasks.takeoverRequestedBy, userId)))
			.run();
		writeEvent(tx, t.id, 'takeover_dropped', actorId, now, { requester: userId, reason: 'exit' });
	}
	return held.length;
}
