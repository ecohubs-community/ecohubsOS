/**
 * The task lifecycle against the real schema: every assertion reads the task
 * rows, events and ledger rows as written.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDb, seedTask, seedUser } from '../test/fixture';
import * as schema from '../db/schema';
import { ROLE_GROUPS } from '$lib/policy';
import { groupBonusFor } from '$lib/tasks/payout';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' as const }))
}));
vi.mock('$lib/server/participation', () => ({ recordParticipation: vi.fn(async () => {}) }));
const discord = vi.hoisted(() => ({
	announceNew: vi.fn(async () => {}),
	announceFinished: vi.fn(async () => {})
}));
vi.mock('$lib/server/tasks/discord', () => discord);

const svc = await import('./service');
const { materialiseTaskDeadlines } = await import('./materialise');

const DAY = 86_400_000;
const HOUR = 3_600_000;
const T0 = new Date('2026-12-14T10:00:00Z');
const at = (days: number) => new Date(T0.getTime() + days * DAY);

const MEMBER = JSON.stringify([ROLE_GROUPS.member]);
const STEWARD = JSON.stringify([ROLE_GROUPS.member, ROLE_GROUPS.steward]);

const trial = () => seedUser(db, { groups: '[]' });
const member = (xp = 100) => seedUser(db, { groups: MEMBER, xp });
const level2 = () => seedUser(db, { groups: MEMBER, xp: 400 });
const steward = () => seedUser(db, { groups: STEWARD, xp: 0 });

function task(id: string) {
	return db.select().from(schema.tasks).where(eq(schema.tasks.id, id)).get()!;
}
function events(id: string) {
	return db
		.select()
		.from(schema.taskEvents)
		.where(eq(schema.taskEvents.taskId, id))
		.all()
		.map((e) => e.action);
}
function ledger(userId: string, kind?: schema.LedgerKind) {
	return db
		.select()
		.from(schema.ledgerEntries)
		.where(
			kind
				? and(eq(schema.ledgerEntries.userId, userId), eq(schema.ledgerEntries.kind, kind))
				: eq(schema.ledgerEntries.userId, userId)
		)
		.all();
}
function eco(userId: string) {
	return db.select().from(schema.user).where(eq(schema.user.id, userId)).get()!.eco;
}

const proof = {
	bodyMd: 'I did all of it, see the link.',
	links: ['https://example.com'],
	images: []
};

async function poster() {
	return member();
}

beforeEach(() => vi.clearAllMocks());

describe('take', () => {
	it('gives 7 days and records it', async () => {
		const p = await poster();
		const a = await trial();
		const t = await seedTask(db, { creatorId: p.id });

		const row = svc.takeTask(a.id, t.id, T0);
		expect(row.state).toBe('taken');
		expect(row.assigneeId).toBe(a.id);
		expect(row.dueAt?.getTime()).toBe(at(7).getTime());
		expect(events(t.id)).toEqual(['taken']);
	});

	it('lets one of two people win; the other gets a 409', async () => {
		const p = await poster();
		const [a, b] = [await member(), await member()];
		const t = await seedTask(db, { creatorId: p.id });

		svc.takeTask(a.id, t.id, T0);
		expect(() => svc.takeTask(b.id, t.id, T0)).toThrow(
			expect.objectContaining({ status: 409, message: 'Someone else just took this task.' })
		);
		expect(task(t.id).assigneeId).toBe(a.id);
		expect(events(t.id)).toEqual(['taken']);
	});

	it('refuses a fourth task in progress, but not with one waiting for a check', async () => {
		const p = await poster();
		const a = await member();
		for (const state of ['taken', 'overdue', 'changes_requested'] as const)
			await seedTask(db, { creatorId: p.id, state, assigneeId: a.id });
		const t = await seedTask(db, { creatorId: p.id });
		expect(() => svc.takeTask(a.id, t.id, T0)).toThrow(expect.objectContaining({ status: 403 }));

		db.update(schema.tasks)
			.set({ state: 'in_review' })
			.where(and(eq(schema.tasks.assigneeId, a.id), eq(schema.tasks.state, 'taken')))
			.run();
		expect(svc.takeTask(a.id, t.id, T0).state).toBe('taken');
	});

	it('refuses a task for a higher level with 403', async () => {
		const p = await poster();
		const a = await member(100);
		const t = await seedTask(db, { creatorId: p.id, whoCanTake: 'experienced' });
		expect(() => svc.takeTask(a.id, t.id, T0)).toThrow(expect.objectContaining({ status: 403 }));
	});
});

describe('submit, review, pay', () => {
	it('pays 125 ECO and 188 XP for an Easy task sent in on time', async () => {
		const p = await poster();
		const a = await member(0);
		const r = await level2();
		const t = await seedTask(db, { creatorId: p.id });

		svc.takeTask(a.id, t.id, T0);
		const sent = svc.submitWork(a.id, t.id, proof, at(2));
		expect(sent.state).toBe('in_review');
		expect(sent.bonusEarned).toBe(true);

		const done = svc.approveTask(r.id, t.id, '', at(3));
		expect(done.state).toBe('done');
		const [paid] = ledger(a.id, 'task_reward');
		expect(paid).toMatchObject({ eco: 125, xp: 188, actorId: r.id });
		expect(discord.announceFinished).toHaveBeenCalledWith(t.id);
		expect(events(t.id)).toEqual(['taken', 'submitted', 'approved']);
	});

	it('keeps the on-time bonus through a request for changes, minus 10% if late after it', async () => {
		const p = await poster();
		const a = await member(0);
		const r = await level2();
		const t = await seedTask(db, { creatorId: p.id });

		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(a.id, t.id, proof, at(1));
		const back = svc.requestChanges(r.id, t.id, 'Add the Spanish terms.', at(2));
		expect(back.state).toBe('changes_requested');
		expect(back.dueAt?.getTime()).toBe(at(9).getTime());
		expect(back.bonusEarned).toBe(true);

		// The new due date passes before the second send.
		materialiseTaskDeadlines(at(10));
		expect(task(t.id)).toMatchObject({ state: 'overdue', wentOverdue: true, bonusEarned: true });
		svc.submitWork(a.id, t.id, proof, at(10.5));
		svc.approveTask(r.id, t.id, 'Good now', at(11));
		expect(ledger(a.id, 'task_reward')[0]).toMatchObject({ eco: 115, xp: 173 });
	});

	it('never lets the creator approve, even at Level 3', async () => {
		const p = await seedUser(db, { groups: MEMBER, xp: 900 });
		const a = await member();
		const t = await seedTask(db, { creatorId: p.id, state: 'in_review', assigneeId: a.id });
		db.insert(schema.taskProofs).values({ taskId: t.id, bodyMd: 'x', createdAt: T0 }).run();
		expect(() => svc.approveTask(p.id, t.id, '', T0)).toThrow(
			expect.objectContaining({ status: 403 })
		);
	});

	it('needs a note to ask for changes', async () => {
		expect(() => svc.requestChanges('x', 'y', '  ', T0)).toThrow(
			expect.objectContaining({ status: 400 })
		);
	});

	it('lets a steward approve anyway over their own request for changes', async () => {
		const p = await poster();
		const a = await member(0);
		const s = await steward();
		const t = await seedTask(db, { creatorId: p.id });

		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(a.id, t.id, proof, at(1));
		svc.requestChanges(s.id, t.id, 'Not quite.', at(2));
		const done = svc.approveAnyway(s.id, t.id, '', at(3));

		expect(done.state).toBe('done');
		const reviews = db
			.select()
			.from(schema.taskReviews)
			.where(eq(schema.taskReviews.taskId, t.id))
			.all();
		expect(reviews).toHaveLength(1);
		expect(reviews[0]).toMatchObject({ reviewerId: s.id, decision: 'approve' });
		expect(ledger(a.id, 'task_reward')[0].eco).toBe(125);
	});

	it('does not pay a member whose exit landed under the approval', async () => {
		const p = await poster();
		const a = await member(0);
		const r = await level2();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(a.id, t.id, proof, at(1));
		db.update(schema.user)
			.set({ membershipStatus: 'exited' })
			.where(eq(schema.user.id, a.id))
			.run();

		expect(svc.approveTask(r.id, t.id, '', at(2)).state).toBe('done');
		expect(ledger(a.id)).toHaveLength(0);
	});

	it('pays nothing after a cancel wins the race', async () => {
		const p = await poster();
		const a = await member(0);
		const r = await level2();
		const s = await steward();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(a.id, t.id, proof, at(1));
		svc.cancelTask(s.id, t.id, 'Not needed', at(2));
		expect(() => svc.approveTask(r.id, t.id, '', at(2))).toThrow(
			expect.objectContaining({ status: 409 })
		);
		expect(ledger(a.id)).toHaveLength(0);
	});
});

describe('give back', () => {
	it('is free before the due date and clears the next person', async () => {
		const p = await poster();
		const a = await member();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		const row = svc.giveBack(a.id, t.id, at(5));
		expect(row).toMatchObject({
			state: 'open',
			assigneeId: null,
			bonusEarned: false,
			wentOverdue: false
		});
		expect(ledger(a.id)).toHaveLength(0);
	});

	it('costs 10% once overdue, never below zero', async () => {
		const p = await poster();
		const a = await seedUser(db, { groups: MEMBER, xp: 100, eco: 4 });
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		materialiseTaskDeadlines(at(7.5));
		svc.giveBack(a.id, t.id, at(7.6));
		expect(eco(a.id)).toBe(0);
		expect(ledger(a.id, 'task_penalty')[0].eco).toBe(-4);
	});
});

describe('deadlines on read', () => {
	it('marks a task overdue one minute after its due date, once', async () => {
		const p = await poster();
		const a = await member();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		const due = at(7);
		const r1 = materialiseTaskDeadlines(new Date(due.getTime() + 60_000));
		const r2 = materialiseTaskDeadlines(new Date(due.getTime() + 60_000));
		expect(r1.overdue).toBeGreaterThanOrEqual(1);
		expect(r2).toEqual({ overdue: 0, takenOver: 0, dropped: 0, released: 0 });
		expect(task(t.id)).toMatchObject({ state: 'overdue', wentOverdue: true });
		expect(events(t.id).filter((e) => e === 'went_overdue')).toHaveLength(1);
	});

	it('releases after 48 hours with a 10% penalty, and the next person gets full reward', async () => {
		const p = await poster();
		const a = await seedUser(db, { groups: MEMBER, xp: 100, eco: 50 });
		const b = await member(0);
		const r = await level2();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		materialiseTaskDeadlines(new Date(at(7).getTime() + 48 * HOUR));
		expect(task(t.id)).toMatchObject({ state: 'open', assigneeId: null, wentOverdue: false });
		expect(eco(a.id)).toBe(40);

		svc.takeTask(b.id, t.id, at(10));
		svc.submitWork(b.id, t.id, proof, at(11));
		svc.approveTask(r.id, t.id, '', at(12));
		expect(ledger(b.id, 'task_reward')[0].eco).toBe(125);
	});

	it('lets a pending takeover hold off the release until the answer window ends', async () => {
		const p = await poster();
		const a = await member();
		const lea = await member();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		const due = at(7).getTime();
		materialiseTaskDeadlines(new Date(due + HOUR));
		svc.requestTakeover(lea.id, t.id, new Date(due + 40 * HOUR));
		materialiseTaskDeadlines(new Date(due + 50 * HOUR));
		expect(task(t.id)).toMatchObject({ state: 'overdue', assigneeId: a.id });
	});
});

describe('takeover', () => {
	async function lateTask() {
		const p = await poster();
		const jonas = await seedUser(db, { groups: MEMBER, xp: 100, eco: 50 });
		const lea = await member();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(jonas.id, t.id, T0);
		materialiseTaskDeadlines(at(7.1));
		svc.requestTakeover(lea.id, t.id, at(7.2));
		return { t, jonas, lea };
	}

	it('keep gives 3 more days and the bonus does not come back', async () => {
		const { t, jonas } = await lateTask();
		const row = svc.keepTask(jonas.id, t.id, at(7.3));
		expect(row).toMatchObject({
			state: 'taken',
			assigneeId: jonas.id,
			takeoverRequestedBy: null,
			wentOverdue: true
		});
		expect(row.dueAt?.getTime()).toBe(at(10.3).getTime());
		expect(svc.submitWork(jonas.id, t.id, proof, at(8)).bonusEarned).toBe(false);
	});

	it('hand over is free and moves it with 7 days at the lower reward', async () => {
		const { t, jonas, lea } = await lateTask();
		const { task: row, dropped } = svc.handOver(jonas.id, t.id, at(7.3));
		expect(dropped).toBe(false);
		expect(row).toMatchObject({
			state: 'taken',
			assigneeId: lea.id,
			wentOverdue: true,
			bonusEarned: false
		});
		expect(eco(jonas.id)).toBe(50);

		const r = await level2();
		svc.submitWork(lea.id, t.id, proof, at(8));
		svc.approveTask(r.id, t.id, '', at(9));
		expect(ledger(lea.id, 'task_reward')[0].eco).toBe(90);
	});

	it('completes after 24 hours without an answer, with the penalty', async () => {
		const { t, jonas, lea } = await lateTask();
		const r = materialiseTaskDeadlines(new Date(at(7.2).getTime() + 24 * HOUR));
		expect(r.takenOver).toBe(1);
		expect(task(t.id)).toMatchObject({ state: 'taken', assigneeId: lea.id });
		expect(eco(jonas.id)).toBe(40);
		expect(events(t.id)).toContain('taken_over');
	});

	it('is dropped when the person who asked has left', async () => {
		const { t, jonas, lea } = await lateTask();
		db.update(schema.user)
			.set({ membershipStatus: 'exited' })
			.where(eq(schema.user.id, lea.id))
			.run();
		const r = materialiseTaskDeadlines(new Date(at(7.2).getTime() + 24 * HOUR));
		expect(r.dropped).toBe(1);
		expect(task(t.id)).toMatchObject({
			state: 'overdue',
			assigneeId: jonas.id,
			takeoverRequestedBy: null
		});
		expect(eco(jonas.id)).toBe(50);
	});

	it('is closed to trial members with 403', async () => {
		const p = await poster();
		const a = await member();
		const tr = await trial();
		const t = await seedTask(db, { creatorId: p.id, state: 'overdue', assigneeId: a.id });
		expect(() => svc.requestTakeover(tr.id, t.id, T0)).toThrow(
			expect.objectContaining({ status: 403 })
		);
	});
});

describe('steps', () => {
	async function group(bases: ('easy' | 'medium')[], startsAfter: number[][]) {
		const p = await level2();
		const steps = bases.map((size, i) => ({
			title: `Step ${i + 1} title`,
			descriptionMd: 'What this step involves, in words.',
			deliverable: 'It is finished.',
			size,
			startsAfter: startsAfter[i] ?? []
		}));
		const created = svc.createTask(p.id, { title: 'Plan the meetup', steps }, T0);
		return { p, created };
	}

	it('fixes a 45 ECO bonus and makes step 3 wait for steps 1 and 2', async () => {
		const { created } = await group(['medium', 'easy', 'easy'], [[], [], [0, 1]]);
		const g = db
			.select()
			.from(schema.taskGroups)
			.where(eq(schema.taskGroups.id, created.groupId!))
			.get()!;
		expect(g.bonusEco).toBe(45);
		const a = await member();
		expect(() => svc.takeTask(a.id, created.taskIds[2], T0)).toThrow(
			expect.objectContaining({ status: 403 })
		);
		expect(svc.takeTask(a.id, created.taskIds[0], T0).state).toBe('taken');
		expect(discord.announceNew).toHaveBeenCalledTimes(1);
	});

	it('works the bonus out again when a step size changes, until a step is done', async () => {
		const { p, created } = await group(['medium', 'easy', 'easy'], [[], [], []]);
		const bonus = () =>
			db.select().from(schema.taskGroups).where(eq(schema.taskGroups.id, created.groupId!)).get()!
				.bonusEco;
		expect(bonus()).toBe(45);
		svc.editTask(p.id, created.taskIds[1], { size: 'medium' }, T0);
		expect(bonus()).toBe(groupBonusFor([250, 250, 100]));

		db.update(schema.tasks)
			.set({ state: 'done' })
			.where(eq(schema.tasks.id, created.taskIds[0]))
			.run();
		svc.editTask(p.id, created.taskIds[2], { size: 'medium' }, T0);
		expect(bonus()).toBe(groupBonusFor([250, 250, 100]));
	});

	it('refuses steps from a Level 1 member and a forward link', async () => {
		const l1 = await member(100);
		const step = {
			title: 'Step title',
			descriptionMd: 'What this step involves.',
			deliverable: 'Done.',
			size: 'easy'
		};
		expect(() => svc.createTask(l1.id, { title: 'Two steps', steps: [step, step] }, T0)).toThrow(
			expect.objectContaining({ status: 403 })
		);
		const l2 = await level2();
		expect(() =>
			svc.createTask(
				l2.id,
				{ title: 'Two steps', steps: [{ ...step, startsAfter: [1] }, step] },
				T0
			)
		).toThrow(expect.objectContaining({ status: 400 }));
	});

	it('refuses a trial member posting at all', async () => {
		const tr = await trial();
		expect(() =>
			svc.createTask(
				tr.id,
				{
					title: 'A task',
					descriptionMd: 'Something that needs doing.',
					deliverable: 'Done.',
					size: 'easy'
				},
				T0
			)
		).toThrow(expect.objectContaining({ status: 403 }));
	});

	async function finish(taskId: string, doerId: string, reviewerId: string, when: Date) {
		svc.takeTask(doerId, taskId, when);
		svc.submitWork(doerId, taskId, proof, when);
		svc.approveTask(reviewerId, taskId, '', new Date(when.getTime() + HOUR));
	}

	it('splits the bonus by what each step pays', async () => {
		const { created } = await group(['medium', 'easy', 'easy'], [[], [0], [1]]);
		const [maya, jonas, ana, r] = [await member(), await member(), await member(), await steward()];
		await finish(created.taskIds[0], maya.id, r.id, at(1));
		expect(ledger(maya.id, 'group_bonus')).toHaveLength(0);
		await finish(created.taskIds[1], jonas.id, r.id, at(2));
		await finish(created.taskIds[2], ana.id, r.id, at(3));
		expect(ledger(maya.id, 'group_bonus')[0]).toMatchObject({ eco: 25, xp: 38 });
		expect(ledger(jonas.id, 'group_bonus')[0]).toMatchObject({ eco: 10, xp: 15 });
		expect(ledger(ana.id, 'group_bonus')[0]).toMatchObject({ eco: 10, xp: 15 });
	});

	it('pays one credit to someone who did two steps', async () => {
		const { created } = await group(['medium', 'easy', 'easy'], [[], [], []]);
		const [maya, jonas, r] = [await member(), await member(), await steward()];
		await finish(created.taskIds[0], maya.id, r.id, at(1));
		await finish(created.taskIds[1], jonas.id, r.id, at(2));
		await finish(created.taskIds[2], jonas.id, r.id, at(3));
		const rows = ledger(jonas.id, 'group_bonus');
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ eco: 20, xp: 30 });
	});

	it('pays at the cancel of the last open step, and not the cancelled share', async () => {
		const { created } = await group(['medium', 'easy', 'easy'], [[], [0], [1]]);
		const [maya, jonas, s] = [await member(), await member(), await steward()];
		await finish(created.taskIds[0], maya.id, s.id, at(1));
		await finish(created.taskIds[1], jonas.id, s.id, at(2));
		svc.cancelTask(s.id, created.taskIds[2], 'Not needed', at(3));
		expect(ledger(maya.id, 'group_bonus')[0].eco).toBe(25);
		expect(ledger(jonas.id, 'group_bonus')[0].eco).toBe(10);
		const all = db
			.select()
			.from(schema.ledgerEntries)
			.where(eq(schema.ledgerEntries.sourceId, created.groupId!))
			.all();
		expect(all.reduce((s, r) => s + r.eco, 0)).toBe(35);
	});

	it('lets a step start once its earlier step is cancelled or archived', async () => {
		const { created } = await group(['easy', 'easy'], [[], [0]]);
		const [s, a] = [await steward(), await member()];
		svc.cancelTask(s.id, created.taskIds[0], null, at(1));
		svc.archiveTask(s.id, created.taskIds[0], at(1));
		expect(svc.takeTask(a.id, created.taskIds[1], at(2)).state).toBe('taken');
	});
});

describe('cancel, release, reopen, edit', () => {
	it('lets the creator cancel an untaken task but not a taken one', async () => {
		const p = await poster();
		const a = await member();
		const t1 = await seedTask(db, { creatorId: p.id });
		expect(svc.cancelTask(p.id, t1.id, null, T0).state).toBe('cancelled');
		const t2 = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t2.id, T0);
		expect(() => svc.cancelTask(p.id, t2.id, null, T0)).toThrow(
			expect.objectContaining({ status: 403 })
		);
	});

	it('releases without a penalty and reopens a cancel', async () => {
		const p = await poster();
		const a = await seedUser(db, { groups: MEMBER, xp: 100, eco: 30 });
		const s = await steward();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		materialiseTaskDeadlines(at(7.5));
		expect(svc.releaseTask(s.id, t.id, at(7.6))).toMatchObject({
			state: 'open',
			assigneeId: null,
			wentOverdue: false
		});
		expect(eco(a.id)).toBe(30);
		svc.cancelTask(s.id, t.id, null, at(8));
		expect(svc.reopenTask(s.id, t.id, at(9)).state).toBe('open');
	});

	it('locks the size once someone is on it', async () => {
		const p = await poster();
		const a = await member();
		const s = await steward();
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		expect(() => svc.editTask(s.id, t.id, { size: 'hard' }, T0)).toThrow(
			expect.objectContaining({ status: 400 })
		);
		const row = svc.editTask(s.id, t.id, { title: 'A better title' }, T0);
		expect(row.title).toBe('A better title');
		expect(events(t.id)).toContain('edited');
	});

	it('changes the reward with the size while open', async () => {
		const p = await poster();
		const t = await seedTask(db, { creatorId: p.id });
		expect(svc.editTask(p.id, t.id, { size: 'medium' }, T0).rewardEco).toBe(250);
	});
});

describe('exit', () => {
	it('puts back held tasks, including in review, without penalty', async () => {
		const p = await poster();
		const a = await seedUser(db, { groups: MEMBER, xp: 100, eco: 30 });
		const t1 = await seedTask(db, { creatorId: p.id, state: 'in_review', assigneeId: a.id });
		const t2 = await seedTask(db, {
			creatorId: p.id,
			state: 'overdue',
			assigneeId: a.id,
			wentOverdue: true
		});
		const n = db.transaction((tx) => svc.releaseHeldTasksTx(tx, a.id, null, T0));
		expect(n).toBe(2);
		expect(task(t1.id)).toMatchObject({ state: 'open', assigneeId: null });
		expect(task(t2.id)).toMatchObject({ state: 'open', wentOverdue: false });
		expect(ledger(a.id, 'task_penalty')).toHaveLength(0);
	});
});

describe('boosts', () => {
	const KEY = '0b7c1c52-3f0e-4d7b-9a51-2f6f0f3a1c11';
	const KEY2 = '0b7e2c14-93aa-4d1b-a5c8-2e6f7d90c1b3';
	const giver = (eco = 200) => seedUser(db, { groups: '[]', eco });
	const boosts = (taskId: string) =>
		db.select().from(schema.taskBoosts).where(eq(schema.taskBoosts.taskId, taskId)).all();
	const xp = (userId: string) =>
		db.select().from(schema.user).where(eq(schema.user.id, userId)).get()!.xp;

	async function boosted() {
		const p = await poster();
		const [ana, tomas] = [await giver(), await giver()];
		const t = await seedTask(db, { creatorId: p.id });
		svc.boostTask(ana.id, t.id, 25, undefined, T0);
		svc.boostTask(tomas.id, t.id, 50, undefined, T0);
		return { t, p, ana, tomas };
	}

	it('takes the ECO at once, holds it on the task and leaves XP alone', async () => {
		const { t, ana } = await boosted();
		expect(eco(ana.id)).toBe(175);
		expect(xp(ana.id)).toBe(0);
		const row = boosts(t.id).find((b) => b.userId === ana.id)!;
		expect(row).toMatchObject({ eco: 25, paidAt: null, refundedAt: null });
		expect(ledger(ana.id)).toEqual([
			expect.objectContaining({
				kind: 'boost',
				eco: -25,
				xp: 0,
				sourceType: 'task_boost',
				sourceId: row.id
			})
		]);
		expect(events(t.id)).toEqual(['boosted', 'boosted']);
	});

	it('pays every boost in full on top of the reward, with XP from the task alone', async () => {
		const { t, ana, tomas } = await boosted();
		const a = await member(0);
		const r = await level2();
		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(a.id, t.id, proof, at(1));
		svc.approveTask(r.id, t.id, '', at(2));

		expect(eco(a.id)).toBe(125 + 75);
		expect(xp(a.id)).toBe(188);
		expect(ledger(a.id, 'task_reward')).toEqual([expect.objectContaining({ eco: 125, xp: 188 })]);
		expect(
			ledger(a.id, 'boost_payout')
				.map((e) => [e.eco, e.xp])
				.sort()
		).toEqual([
			[25, 0],
			[50, 0]
		]);
		expect(boosts(t.id).every((b) => b.paidAt !== null && b.refundedAt === null)).toBe(true);
		expect([eco(ana.id), eco(tomas.id)]).toEqual([175, 150]);
	});

	it('does not cut a boost when the task is late', async () => {
		const { t } = await boosted();
		const a = await member(0);
		const r = await level2();
		svc.takeTask(a.id, t.id, T0);
		materialiseTaskDeadlines(at(7.1));
		svc.submitWork(a.id, t.id, proof, at(7.2));
		svc.approveTask(r.id, t.id, '', at(8));
		expect(eco(a.id)).toBe(90 + 75);
		expect(xp(a.id)).toBe(135);
	});

	it('moves with a takeover to whoever finishes', async () => {
		const { t } = await boosted();
		const [jonas, lea, r] = [await member(), await member(), await level2()];
		svc.takeTask(jonas.id, t.id, T0);
		materialiseTaskDeadlines(at(7.1));
		svc.requestTakeover(lea.id, t.id, at(7.2));
		materialiseTaskDeadlines(at(8.3));
		expect(task(t.id).assigneeId).toBe(lea.id);
		svc.submitWork(lea.id, t.id, proof, at(9));
		svc.approveTask(r.id, t.id, '', at(10));
		expect(ledger(lea.id, 'boost_payout').reduce((s, e) => s + e.eco, 0)).toBe(75);
		expect(ledger(jonas.id, 'boost_payout')).toHaveLength(0);
	});

	it('stays on the task through a give-back and a release', async () => {
		const { t } = await boosted();
		const [a, s] = [await member(), await steward()];
		svc.takeTask(a.id, t.id, T0);
		svc.giveBack(a.id, t.id, at(1));
		svc.takeTask(a.id, t.id, at(1));
		svc.releaseTask(s.id, t.id, at(2));
		expect(boosts(t.id).every((b) => !b.paidAt && !b.refundedAt)).toBe(true);
	});

	it('gives each boost back when the task is cancelled', async () => {
		const { t, ana, tomas } = await boosted();
		const s = await steward();
		svc.cancelTask(s.id, t.id, 'Not needed', at(1));
		expect([eco(ana.id), eco(tomas.id)]).toEqual([200, 200]);
		expect(ledger(ana.id, 'boost_refund')).toEqual([expect.objectContaining({ eco: 25, xp: 0 })]);
		const cancelled = db
			.select()
			.from(schema.taskEvents)
			.where(and(eq(schema.taskEvents.taskId, t.id), eq(schema.taskEvents.action, 'cancelled')))
			.get()!;
		expect(JSON.parse(cancelled.metadata!).boostsReturned).toBe(75);
	});

	it('keeps the boost of someone who left, and pays it if the task is reopened', async () => {
		const { t, ana, tomas } = await boosted();
		const [a, r, s] = [await member(0), await level2(), await steward()];
		db.update(schema.user)
			.set({ membershipStatus: 'exited', eco: 0 })
			.where(eq(schema.user.id, ana.id))
			.run();
		svc.cancelTask(s.id, t.id, '', at(1));
		expect([eco(ana.id), eco(tomas.id)]).toEqual([0, 200]);

		svc.reopenTask(s.id, t.id, at(2));
		expect(eco(tomas.id)).toBe(200);
		svc.takeTask(a.id, t.id, at(2));
		svc.submitWork(a.id, t.id, proof, at(3));
		svc.approveTask(r.id, t.id, '', at(4));
		expect(ledger(a.id, 'boost_payout').map((e) => e.eco)).toEqual([25]);
	});

	it('refunds someone on standby', async () => {
		const { t, ana } = await boosted();
		const s = await steward();
		db.update(schema.user)
			.set({ membershipStatus: 'standby' })
			.where(eq(schema.user.id, ana.id))
			.run();
		svc.cancelTask(s.id, t.id, '', at(1));
		expect(eco(ana.id)).toBe(200);
	});

	it('gives boosts back when nobody can be paid for the approved task', async () => {
		const { t, ana, tomas } = await boosted();
		const [a, r] = [await member(0), await level2()];
		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(a.id, t.id, proof, at(1));
		db.update(schema.user)
			.set({ membershipStatus: 'exited' })
			.where(eq(schema.user.id, a.id))
			.run();
		svc.approveTask(r.id, t.id, '', at(2));
		expect(ledger(a.id)).toHaveLength(0);
		expect([eco(ana.id), eco(tomas.id)]).toEqual([200, 200]);
	});

	it("pays a step's boost with that step and leaves the finishing bonus at 10% of the bases", async () => {
		const p = await level2();
		const ana = await giver();
		const [jonas, r] = [await member(0), await steward()];
		const step = (startsAfter: number[]) => ({
			title: 'A step title',
			descriptionMd: 'What this step involves.',
			deliverable: 'Step done.',
			size: 'easy',
			startsAfter
		});
		const { taskIds, groupId } = svc.createTask(
			p.id,
			{ title: 'Two steps', steps: [step([]), step([0])] },
			T0
		);
		// A step that still waits can be boosted too.
		svc.boostTask(ana.id, taskIds[1], 100, undefined, T0);
		for (const id of taskIds) {
			svc.takeTask(jonas.id, id, at(1));
			svc.submitWork(jonas.id, id, proof, at(1));
			svc.approveTask(r.id, id, '', at(2));
			const paid = ledger(jonas.id, 'boost_payout').length;
			expect(paid).toBe(id === taskIds[1] ? 1 : 0);
		}
		const group = db
			.select()
			.from(schema.taskGroups)
			.where(eq(schema.taskGroups.id, groupId!))
			.get()!;
		expect(group.bonusEco).toBe(20);
		expect(ledger(jonas.id, 'group_bonus')[0].eco).toBe(20);
	});

	it('lets the poster boost, but never the person doing it', async () => {
		const p = await seedUser(db, { groups: MEMBER, eco: 100 });
		const a = await seedUser(db, { groups: MEMBER, eco: 100 });
		const t = await seedTask(db, { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		svc.boostTask(p.id, t.id, 25, undefined, T0);
		expect(() => svc.boostTask(a.id, t.id, 25, undefined, T0)).toThrow(
			expect.objectContaining({ status: 403 })
		);
		expect(eco(a.id)).toBe(100);
		expect(boosts(t.id)).toHaveLength(1);
	});

	it.each(['in_review', 'done', 'cancelled', 'archived'] as const)(
		'refuses a task that is %s with 409',
		async (state) => {
			const p = await poster();
			const g = await giver();
			const t = await seedTask(db, { creatorId: p.id, state, assigneeId: p.id });
			expect(() => svc.boostTask(g.id, t.id, 25, undefined, T0)).toThrow(
				expect.objectContaining({ status: 409 })
			);
			expect(eco(g.id)).toBe(200);
		}
	);

	it.each([30, 0, -25, '25', null, 25.5])('refuses %j as an amount', async (amount) => {
		const { t, ana } = await boosted();
		expect(() => svc.boostTask(ana.id, t.id, amount, undefined, T0)).toThrow(
			expect.objectContaining({ status: 400 })
		);
		expect(eco(ana.id)).toBe(175);
	});

	it('refuses more than the balance and writes nothing', async () => {
		const p = await poster();
		const g = await giver(40);
		const t = await seedTask(db, { creatorId: p.id });
		svc.boostTask(g.id, t.id, 25, undefined, T0);
		expect(() => svc.boostTask(g.id, t.id, 25, undefined, T0)).toThrow(
			expect.objectContaining({ status: 409, message: "You have 15 ECO, so you can't give 25." })
		);
		expect(eco(g.id)).toBe(15);
		expect(boosts(t.id)).toHaveLength(1);
		expect(ledger(g.id)).toHaveLength(1);
		expect(events(t.id)).toEqual(['boosted']);
	});

	it('takes the ECO once when the same boost is sent again', async () => {
		const p = await poster();
		const g = await giver();
		const t = await seedTask(db, { creatorId: p.id });
		svc.boostTask(g.id, t.id, 50, KEY, T0);
		svc.boostTask(g.id, t.id, 50, KEY, at(0.1));
		expect(eco(g.id)).toBe(150);
		expect(boosts(t.id)).toHaveLength(1);
		expect(events(t.id)).toEqual(['boosted']);
		expect(() => svc.boostTask(g.id, t.id, 100, KEY, at(0.2))).toThrow(
			expect.objectContaining({ status: 409 })
		);
		expect(eco(g.id)).toBe(150);
	});

	it('says a repeated boost went through even when the task has moved on', async () => {
		const p = await poster();
		const g = await giver();
		const a = await giver();
		const t = await seedTask(db, { creatorId: p.id });
		svc.boostTask(g.id, t.id, 50, KEY2, T0);
		db.update(schema.tasks)
			.set({ state: 'in_review', assigneeId: a.id })
			.where(eq(schema.tasks.id, t.id))
			.run();
		expect(svc.boostTask(g.id, t.id, 50, KEY2, at(0.1)).id).toBe(t.id);
		expect(eco(g.id)).toBe(150);
		// Someone else cannot use the key to ask about it.
		expect(() => svc.boostTask(a.id, t.id, 50, KEY2, at(0.1))).toThrow(
			expect.objectContaining({ status: 409 })
		);
	});

	it('never writes XP on any boost row', async () => {
		const rows = db.select().from(schema.ledgerEntries).all();
		const mine = rows.filter((r) => r.kind.startsWith('boost'));
		expect(mine.length).toBeGreaterThan(0);
		expect(mine.every((r) => r.xp === 0)).toBe(true);
		// What went in came out, or is still held.
		const heldEco = db
			.select()
			.from(schema.taskBoosts)
			.all()
			.filter((b) => !b.paidAt && !b.refundedAt)
			.reduce((s, b) => s + b.eco, 0);
		expect(mine.reduce((s, r) => s + r.eco, 0)).toBe(-heldEco);
	});
});
