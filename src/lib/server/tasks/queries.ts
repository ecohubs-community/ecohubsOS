/**
 * The task board's reads: list tabs, the task page, to-dos, the month board
 * and "who can work on it" counts.
 *
 * EcoHubs has tens of tasks, not thousands, so the list reads every task that
 * is not archived plus the latest finished ones in a few queries and works out
 * the rest in memory. Every card carries `availableActions` for this viewer,
 * so the page never decides a rule itself.
 *
 * Callers run `materialiseTaskDeadlines` first.
 */

import { db } from '$lib/server/db';
import {
	ledgerEntries,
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
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { can, parseGroupsJson, POLICY, resolveRole, type MembershipStatus } from '$lib/policy';
import { getLevel } from '$lib/utils/balances.utils';
import { availableActions, canPostSteps, canTakeByAudience, type Viewer } from '$lib/tasks/actions';
import { FORMER_MEMBER } from '$lib/members';
import { boostedBy, firstLine } from '$lib/tasks/words';
import type { TaskSize } from '$lib/tasks/sizes';
import { TASK_AUDIENCES, type TaskAudience, type TaskState } from '$lib/tasks/types';
import {
	isGroupCard,
	type GroupCard,
	type HistoryItem,
	type LeaderRow,
	type Person,
	type TaskCard,
	type TaskDetail,
	type ViewerSummary
} from '$lib/tasks/view';
import { latestProofs, loadViewer, reviewedLatest } from '$lib/server/tasks/service';
import { boostTotal, shownBoosts, type Booster } from '$lib/server/tasks/boosts';
import { thankedByCounts } from '$lib/server/thanks';
import type { TaskTodoSummary } from '$lib/todo';

const SETTLED: TaskState[] = ['done', 'cancelled', 'archived'];
const DONE_LIMIT = 30;

// ---------------------------------------------------------------------------
// Viewer
// ---------------------------------------------------------------------------

export function getViewer(userId: string): Viewer {
	return db.transaction((tx) => loadViewer(tx, userId));
}

export function viewerSummary(viewer: Viewer, name: string, xp: number): ViewerSummary {
	return {
		id: viewer.id,
		name,
		role: resolveRole(viewer.groups),
		level: viewer.level,
		xp,
		inProgress: viewer.inProgress,
		canCreate: can('task.create', viewer).allowed,
		canPostSteps: canPostSteps(viewer),
		canManage: can('task.manage', viewer).allowed
	};
}

// ---------------------------------------------------------------------------
// Building cards
// ---------------------------------------------------------------------------

interface PersonRow {
	id: string;
	name: string;
	displayName: string | null;
	avatar: string | null;
}

function displayName(u: Pick<PersonRow, 'name' | 'displayName'>): string {
	return u.displayName?.trim() || u.name;
}

function loadPeople(ids: Iterable<string | null | undefined>): Map<string, Person> {
	const unique = [...new Set([...ids].filter((x): x is string => !!x))];
	const map = new Map<string, Person>();
	if (unique.length === 0) return map;
	const rows = db
		.select({
			id: userTable.id,
			name: userTable.name,
			displayName: userTable.displayName,
			avatar: userTable.avatar
		})
		.from(userTable)
		.where(inArray(userTable.id, unique))
		.all();
	for (const r of rows) map.set(r.id, { id: r.id, name: displayName(r), avatar: r.avatar });
	return map;
}

function person(
	people: Map<string, Person>,
	id: string | null,
	legacyName?: string | null
): Person | null {
	if (id) return people.get(id) ?? { id: null, name: FORMER_MEMBER, avatar: null };
	if (legacyName) return { id: null, name: legacyName, avatar: null };
	return null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

interface Context {
	viewer: Viewer;
	people: Map<string, Person>;
	/** task id → ids it starts after. */
	deps: Map<string, string[]>;
	byId: Map<string, Task>;
	groups: Map<string, { id: string; title: string; bonusEco: number }>;
	stepCount: Map<string, number>;
	/** In-review tasks whose latest work the viewer already checked. */
	reviewed: Set<string>;
	boosts: Map<string, Booster[]>;
	/** Done tasks whose doer is no longer a member. */
	doerLeft: Set<string>;
	thankedBy: Map<string, number>;
}

function reviewedBy(viewerId: string, rows: Task[]): Set<string> {
	const ids = rows.filter((t) => t.state === 'in_review').map((t) => t.id);
	return db.transaction((tx) => reviewedLatest(tx, viewerId, ids));
}

function doneByLeavers(rows: Task[]): Set<string> {
	const done = rows.filter((t) => t.state === 'done' && t.assigneeId !== null);
	if (done.length === 0) return new Set();
	const left = new Set(
		db
			.select({ id: userTable.id })
			.from(userTable)
			.where(
				and(
					inArray(userTable.id, [...new Set(done.map((t) => t.assigneeId as string))]),
					eq(userTable.membershipStatus, 'exited')
				)
			)
			.all()
			.map((r) => r.id)
	);
	return new Set(done.filter((t) => left.has(t.assigneeId as string)).map((t) => t.id));
}

function waitsFor(task: Task, ctx: Context): number[] {
	return (ctx.deps.get(task.id) ?? [])
		.map((id) => ctx.byId.get(id))
		.filter((d): d is Task => !!d && !SETTLED.includes(d.state))
		.map((d) => (d.stepIndex ?? 0) + 1)
		.sort((a, b) => a - b);
}

function card(task: Task, ctx: Context): TaskCard {
	const waits = task.state === 'open' ? waitsFor(task, ctx) : [];
	const { actions, blocked } = availableActions(
		{
			state: task.state,
			whoCanTake: task.whoCanTake,
			creatorId: task.creatorId,
			assigneeId: task.assigneeId,
			takeoverRequestedBy: task.takeoverRequestedBy,
			waiting: waits.length > 0,
			reviewed: ctx.reviewed.has(task.id),
			doerLeft: ctx.doerLeft.has(task.id)
		},
		ctx.viewer
	);
	const boosts = ctx.boosts.get(task.id) ?? [];
	const group = task.groupId ? ctx.groups.get(task.groupId) : undefined;
	return {
		id: task.id,
		title: task.title,
		firstLine: firstLine(task.descriptionMd),
		size: task.size as TaskSize,
		rewardEco: task.rewardEco,
		whoCanTake: task.whoCanTake,
		state: task.state,
		groupId: task.groupId,
		stepIndex: task.stepIndex,
		groupTitle: group?.title ?? null,
		stepCount: task.groupId ? (ctx.stepCount.get(task.groupId) ?? null) : null,
		waitsFor: waits,
		creator: person(ctx.people, task.creatorId, task.legacyCreatorName),
		assignee: person(ctx.people, task.assigneeId, task.legacyAssigneeName),
		takeoverBy: person(ctx.people, task.takeoverRequestedBy),
		takenAt: iso(task.takenAt),
		dueAt: iso(task.dueAt),
		submittedAt: iso(task.submittedAt),
		completedAt: iso(task.completedAt),
		takeoverRequestedAt: iso(task.takeoverRequestedAt),
		createdAt: task.createdAt.toISOString(),
		bonusEarned: task.bonusEarned,
		wentOverdue: task.wentOverdue,
		boostEco: boostTotal(boosts),
		boosterCount: boosts.length,
		thankedBy: ctx.thankedBy.get(task.id) ?? 0,
		actions: [...actions],
		blocked
	};
}

/** Load tasks and everything their cards need, in a fixed number of queries. */
function contextFor(viewer: Viewer, rows: Task[], extraGroupTaskIds: Task[] = []): Context {
	const all = [...rows, ...extraGroupTaskIds];
	const byId = new Map(all.map((t) => [t.id, t]));
	const groupIds = [...new Set(all.map((t) => t.groupId).filter((g): g is string => !!g))];

	// Steps of every group in view, so waits and step counts are complete.
	if (groupIds.length > 0) {
		for (const t of db.select().from(tasks).where(inArray(tasks.groupId, groupIds)).all())
			byId.set(t.id, t);
	}
	const deps = new Map<string, string[]>();
	const ids = [...byId.keys()];
	if (ids.length > 0) {
		for (const d of db
			.select()
			.from(taskDependencies)
			.where(inArray(taskDependencies.taskId, ids))
			.all()) {
			deps.set(d.taskId, [...(deps.get(d.taskId) ?? []), d.dependsOnTaskId]);
		}
	}
	const groups = new Map<string, { id: string; title: string; bonusEco: number }>();
	const stepCount = new Map<string, number>();
	if (groupIds.length > 0) {
		for (const g of db
			.select({ id: taskGroups.id, title: taskGroups.title, bonusEco: taskGroups.bonusEco })
			.from(taskGroups)
			.where(inArray(taskGroups.id, groupIds))
			.all())
			groups.set(g.id, g);
		for (const t of byId.values())
			if (t.groupId) stepCount.set(t.groupId, (stepCount.get(t.groupId) ?? 0) + 1);
	}
	const people = loadPeople(
		[...byId.values()].flatMap((t) => [t.creatorId, t.assigneeId, t.takeoverRequestedBy])
	);
	const known = [...byId.values()];
	return {
		viewer,
		people,
		deps,
		byId,
		groups,
		stepCount,
		reviewed: reviewedBy(viewer.id, known),
		boosts: shownBoosts(known),
		doerLeft: doneByLeavers(known),
		thankedBy: thankedByCounts(known.filter((t) => t.state === 'done').map((t) => t.id))
	};
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export interface TaskList {
	forYou: (TaskCard | GroupCard)[];
	runningLate: TaskCard[];
	someoneOn: TaskCard[];
	mine: TaskCard[];
	toReview: TaskCard[];
	done: TaskCard[];
}

const byNewest = (a: { createdAt: string }, b: { createdAt: string }) =>
	b.createdAt.localeCompare(a.createdAt);

/** A boosted card: one with ECO held on something the viewer can take. */
function isBoosted(item: TaskCard | GroupCard): boolean {
	return isGroupCard(item)
		? item.steps.some((s) => s.boostEco > 0 && s.actions.includes('take'))
		: item.boostEco > 0;
}

export function listTasks(viewer: Viewer): TaskList {
	const live = db
		.select()
		.from(tasks)
		.where(inArray(tasks.state, ['open', 'taken', 'overdue', 'in_review', 'changes_requested']))
		.all();
	const done = db
		.select()
		.from(tasks)
		.where(eq(tasks.state, 'done'))
		.orderBy(desc(tasks.completedAt))
		.limit(DONE_LIMIT)
		.all();
	const ctx = contextFor(viewer, [...live, ...done]);
	const cards = live.map((t) => card(t, ctx));

	// For you: takeable tasks, a group's steps together as one card.
	const takeable = cards.filter((c) => c.actions.includes('take'));
	const forYou: (TaskCard | GroupCard)[] = [];
	const seenGroups = new Set<string>();
	for (const c of takeable.sort(byNewest)) {
		if (!c.groupId) {
			forYou.push(c);
			continue;
		}
		if (seenGroups.has(c.groupId)) continue;
		seenGroups.add(c.groupId);
		const g = ctx.groups.get(c.groupId);
		const steps = [...ctx.byId.values()]
			.filter((t) => t.groupId === c.groupId)
			.sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0))
			.map((t) => card(t, ctx));
		forYou.push({ id: c.groupId, title: g?.title ?? c.title, bonusEco: g?.bonusEco ?? 0, steps });
	}

	// Boosted ones first; the sort is stable, so newest stays first in each half.
	forYou.sort((a, b) => Number(isBoosted(b)) - Number(isBoosted(a)));

	const notMine = (c: TaskCard) => c.assignee?.id !== viewer.id;
	return {
		forYou,
		runningLate: cards.filter((c) => c.state === 'overdue' && notMine(c)).sort(byNewest),
		someoneOn: cards
			.filter((c) => ['taken', 'in_review', 'changes_requested'].includes(c.state) && notMine(c))
			.sort(byNewest),
		mine: cards
			.filter((c) => c.assignee?.id === viewer.id || c.creator?.id === viewer.id)
			.sort(
				(a, b) =>
					Number(b.assignee?.id === viewer.id) - Number(a.assignee?.id === viewer.id) ||
					byNewest(a, b)
			),
		toReview: cards.filter((c) => c.actions.includes('approve')).sort(byNewest),
		done: done.map((t) => card(t, ctx))
	};
}

// ---------------------------------------------------------------------------
// The task page
// ---------------------------------------------------------------------------

function parseList(raw: string | null): string[] {
	try {
		const v = JSON.parse(raw ?? '[]');
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
	} catch {
		return [];
	}
}

function parseMeta(raw: string | null): Record<string, unknown> {
	try {
		const v = JSON.parse(raw ?? 'null');
		return v && typeof v === 'object' ? v : {};
	} catch {
		return {};
	}
}

function historyText(
	action: string,
	actor: string,
	meta: Record<string, unknown>,
	name: (id: unknown) => string
): string | null {
	switch (action) {
		case 'created':
			return `${actor} posted it`;
		case 'imported':
			return 'Moved over from Puckstack';
		case 'taken':
			return `${actor} took it`;
		case 'submitted':
			return `${actor} sent in their work`;
		case 'given_back':
			return meta.late ? `${actor} gave it back late` : `${actor} gave it back`;
		case 'takeover_requested':
			return `${actor} asked to take over`;
		case 'kept':
			return `${actor} kept it for ${POLICY.tasks.keepDays} more days`;
		case 'handed_over':
			return `${name(meta.from)} handed it over to ${name(meta.to)}`;
		case 'taken_over':
			return `${name(meta.to)} took it over after ${POLICY.tasks.takeoverAnswerHours} hours without an answer`;
		case 'takeover_dropped':
			return 'The offer to take over was dropped';
		case 'went_overdue':
			return 'It went past its due date';
		case 'auto_released':
			return `It went back to the list, ${POLICY.tasks.releaseGraceHours} hours after its due date`;
		case 'approved':
			return meta.override ? `${actor} approved it as a steward` : `${actor} said it looks good`;
		case 'review_approved':
			return `${actor} said it looks good`;
		case 'changes_requested':
			return `${actor} asked for a few changes`;
		case 'released':
			return meta.reason === 'exit'
				? `It went back to the list when ${name(meta.from)}'s membership ended`
				: `${actor} put it back on the list`;
		case 'cancelled':
			return `${actor} cancelled it`;
		case 'reopened':
			return `${actor} reopened it`;
		case 'archived':
			return `${actor} archived it`;
		case 'edited':
			return `${actor} edited it`;
		default:
			return null;
	}
}

export function taskDetail(taskId: string, viewer: Viewer): TaskDetail | null {
	const task = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
	if (!task) return null;
	const ctx = contextFor(viewer, [task]);
	const base = card(task, ctx);

	const proofs = db
		.select()
		.from(taskProofs)
		.where(eq(taskProofs.taskId, task.id))
		.orderBy(asc(taskProofs.createdAt), asc(sql`rowid`))
		.all();
	const reviews = db
		.select()
		.from(taskReviews)
		.where(eq(taskReviews.taskId, task.id))
		.orderBy(asc(taskReviews.createdAt))
		.all();
	const comments = db
		.select()
		.from(taskComments)
		.where(eq(taskComments.taskId, task.id))
		.orderBy(asc(taskComments.createdAt))
		.all();
	const events = db
		.select()
		.from(taskEvents)
		.where(eq(taskEvents.taskId, task.id))
		.orderBy(asc(taskEvents.createdAt), asc(sql`rowid`))
		.all();

	const metas = events.map((e) => parseMeta(e.metadata));
	const boosts = ctx.boosts.get(task.id) ?? [];
	const people = loadPeople([
		...ctx.people.keys(),
		...proofs.map((p) => p.submittedBy),
		...reviews.map((r) => r.reviewerId),
		...comments.map((c) => c.userId),
		...events.map((e) => e.actorId),
		...boosts.map((b) => b.userId),
		...metas.flatMap((m) =>
			[m.from, m.to, m.requester].filter((x): x is string => typeof x === 'string')
		)
	]);
	const nameOf = (id: unknown) =>
		typeof id === 'string' ? (people.get(id)?.name ?? FORMER_MEMBER) : 'Someone';

	const history: HistoryItem[] = [];
	for (let i = 0; i < events.length; i++) {
		const e = events[i];
		const createdAt = e.createdAt.toISOString();
		if (e.action === 'boosted') {
			// Boosts one after another on the same day read as one line.
			const perPerson = new Map<string | null, number>();
			let j = i;
			for (; j < events.length; j++) {
				const b = events[j];
				const day = b.createdAt.toISOString().slice(0, 10);
				if (b.action !== 'boosted' || day !== createdAt.slice(0, 10)) break;
				perPerson.set(b.actorId, (perPerson.get(b.actorId) ?? 0) + (Number(metas[j].eco) || 0));
			}
			i = j - 1;
			const { who, amount } = boostedBy(
				[...perPerson].map(([id, eco]) => ({ name: id ? nameOf(id) : FORMER_MEMBER, eco }))
			);
			history.push({ id: e.id, text: `${who} boosted it${amount}`, createdAt });
			continue;
		}
		const text = historyText(e.action, e.actorId ? nameOf(e.actorId) : 'Someone', metas[i], nameOf);
		if (text) history.push({ id: e.id, text, createdAt });
	}

	const lastCancel = [...events].reverse().find((e) => e.action === 'cancelled');
	const cancelMeta = lastCancel ? parseMeta(lastCancel.metadata) : null;
	const lastApproval = [...events].reverse().find((e) => e.action === 'approved');
	const paidEco = lastApproval ? parseMeta(lastApproval.metadata).paidEco : undefined;

	let group: TaskDetail['group'] = null;
	if (task.groupId) {
		const g = ctx.groups.get(task.groupId);
		const steps = [...ctx.byId.values()]
			.filter((t) => t.groupId === task.groupId)
			.sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0));
		group = {
			id: task.groupId,
			title: g?.title ?? task.title,
			bonusEco: g?.bonusEco ?? 0,
			steps: steps.map((s) => ({
				id: s.id,
				title: s.title,
				stepIndex: s.stepIndex ?? 0,
				state: s.state,
				rewardEco: s.rewardEco,
				waitsFor: s.state === 'open' ? waitsFor(s, ctx) : [],
				assignee: person(people, s.assigneeId, s.legacyAssigneeName)
			}))
		};
	}

	return {
		...base,
		descriptionMd: task.descriptionMd,
		deliverable: task.deliverable,
		group,
		proofs: proofs.map((p, i) => {
			const latest = i === proofs.length - 1;
			const onTime =
				(i === 0 && task.bonusEarned) ||
				(latest &&
					task.dueAt !== null &&
					p.createdAt.getTime() <= task.dueAt.getTime() &&
					!task.wentOverdue);
			return {
				id: p.id,
				bodyMd: p.bodyMd,
				links: parseList(p.links),
				images: parseList(p.images),
				submittedBy: person(people, p.submittedBy),
				createdAt: p.createdAt.toISOString(),
				onTime
			};
		}),
		reviews: reviews.map((r) => ({
			id: r.id,
			proofId: r.proofId,
			reviewer: person(people, r.reviewerId),
			decision: r.decision,
			note: r.note,
			createdAt: r.createdAt.toISOString()
		})),
		comments: comments.map((c) => ({
			id: c.id,
			user: person(people, c.userId),
			bodyMd: c.bodyMd,
			createdAt: c.createdAt.toISOString()
		})),
		history,
		boosters: boosts.map((b) => ({
			person: person(people, b.userId) ?? { id: null, name: FORMER_MEMBER, avatar: null },
			eco: b.eco
		})),
		cancel:
			task.state === 'cancelled' && cancelMeta
				? {
						reason: typeof cancelMeta.reason === 'string' ? cancelMeta.reason : null,
						byCreator: cancelMeta.byCreator === true,
						boostsReturned: Number(cancelMeta.boostsReturned) || 0
					}
				: null,
		approval: lastApproval
			? {
					reviewer: lastApproval.actorId ? (people.get(lastApproval.actorId) ?? null) : null,
					at: lastApproval.createdAt.toISOString(),
					paidEco: typeof paidEco === 'number' ? paidEco : undefined
				}
			: null
	};
}

/** Whether a stored proof lists this image name. Serving needs it. */
export function proofListsImage(taskId: string, name: string): boolean {
	return db
		.select({ images: taskProofs.images })
		.from(taskProofs)
		.where(eq(taskProofs.taskId, taskId))
		.all()
		.some((p) => parseList(p.images).includes(name));
}

// ---------------------------------------------------------------------------
// To-dos and the sidebar count
// ---------------------------------------------------------------------------

/** The viewer's task to-dos; the sidebar count is how many there are. */
export function taskTodoSources(viewer: Viewer): TaskTodoSummary[] {
	const out: TaskTodoSummary[] = [];
	const mine = db
		.select()
		.from(tasks)
		.where(
			and(eq(tasks.assigneeId, viewer.id), inArray(tasks.state, ['overdue', 'changes_requested']))
		)
		.all();
	// `!=` alone would skip imported tasks with no assignee (NULL never compares).
	const inReview = db
		.select()
		.from(tasks)
		.where(
			and(
				eq(tasks.state, 'in_review'),
				or(isNull(tasks.assigneeId), ne(tasks.assigneeId, viewer.id))
			)
		)
		.all();
	const ids = inReview.map((t) => t.id);
	const { latest, reviewed } = db.transaction((tx) => {
		const latest = latestProofs(tx, ids);
		return { latest, reviewed: reviewedLatest(tx, viewer.id, ids, latest) };
	});
	const reviewable = inReview.filter((t) =>
		availableActions({ ...t, waiting: false, reviewed: reviewed.has(t.id) }, viewer).actions.has(
			'approve'
		)
	);

	const people = loadPeople([
		...mine.map((t) => t.takeoverRequestedBy),
		...reviewable.map((t) => t.assigneeId)
	]);
	const name = (id: string | null) => (id ? (people.get(id)?.name ?? null) : null);

	for (const t of reviewable) {
		out.push({
			kind: 'task_review',
			taskId: t.id,
			title: t.title,
			other: name(t.assigneeId) ?? t.legacyAssigneeName,
			at: iso(latest.get(t.id)?.createdAt ?? t.updatedAt)
		});
	}
	for (const t of mine) {
		if (t.state === 'changes_requested') {
			out.push({
				kind: 'task_changes',
				taskId: t.id,
				title: t.title,
				other: null,
				at: iso(t.dueAt)
			});
		} else if (t.takeoverRequestedBy && t.takeoverRequestedAt) {
			out.push({
				kind: 'task_takeover',
				taskId: t.id,
				title: t.title,
				other: name(t.takeoverRequestedBy),
				at: new Date(
					t.takeoverRequestedAt.getTime() + POLICY.tasks.takeoverAnswerHours * 3_600_000
				).toISOString()
			});
		} else {
			out.push({
				kind: 'task_overdue',
				taskId: t.id,
				title: t.title,
				other: null,
				at: t.dueAt
					? new Date(t.dueAt.getTime() + POLICY.tasks.releaseGraceHours * 3_600_000).toISOString()
					: null
			});
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// This month
// ---------------------------------------------------------------------------

const BOARD_KINDS = ['task_reward', 'group_bonus', 'grant', 'video'] as const;

/** Start of the UTC calendar month. */
export function monthStart(now: Date): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export interface MonthBoard {
	top: LeaderRow[];
	/** The viewer's own row when they are not in the top five, if they earned anything. */
	self: LeaderRow | null;
	month: string;
}

export function monthBoard(viewerId: string, now: Date = new Date()): MonthBoard {
	const since = monthStart(now);
	const rows = db
		.select({
			userId: ledgerEntries.userId,
			xp: sql<number>`sum(${ledgerEntries.xp})`,
			name: userTable.name,
			displayName: userTable.displayName,
			avatar: userTable.avatar
		})
		.from(ledgerEntries)
		.innerJoin(userTable, eq(userTable.id, ledgerEntries.userId))
		.where(
			and(
				inArray(ledgerEntries.kind, [...BOARD_KINDS]),
				gte(ledgerEntries.createdAt, since),
				ne(userTable.membershipStatus, 'exited')
			)
		)
		.groupBy(ledgerEntries.userId)
		.having(sql`sum(${ledgerEntries.xp}) > 0`)
		.orderBy(desc(sql`sum(${ledgerEntries.xp})`), asc(userTable.name))
		.all();
	const ranked: LeaderRow[] = rows.map((r, i) => ({
		userId: r.userId,
		name: displayName(r),
		avatar: r.avatar,
		xp: r.xp,
		rank: i + 1
	}));
	const top = ranked.slice(0, 5);
	const self = top.some((r) => r.userId === viewerId)
		? null
		: (ranked.find((r) => r.userId === viewerId) ?? null);
	return {
		top,
		self,
		month: since.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
	};
}

// ---------------------------------------------------------------------------
// Who can work on it
// ---------------------------------------------------------------------------

/** How many active members could take a task for each audience today. */
export function audienceCounts(): Record<TaskAudience, number> {
	const members = db
		.select({ groups: userTable.groups, xp: userTable.xp, status: userTable.membershipStatus })
		.from(userTable)
		.where(eq(userTable.membershipStatus, 'active'))
		.all();
	const counts = Object.fromEntries(TASK_AUDIENCES.map((a) => [a, 0])) as Record<
		TaskAudience,
		number
	>;
	for (const m of members) {
		const ctx = {
			groups: parseGroupsJson(m.groups),
			status: (m.status ?? 'active') as MembershipStatus,
			level: getLevel(m.xp ?? 0)
		};
		for (const a of TASK_AUDIENCES) if (canTakeByAudience(a, ctx)) counts[a]++;
	}
	return counts;
}
