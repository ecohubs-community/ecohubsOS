import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, seedTask, seedUser } from '../test/fixture';
import * as schema from '../db/schema';
import { ROLE_GROUPS } from '$lib/policy';

// A fresh database per test: the list reads every task.
let current = createTestDb();
vi.mock('$lib/server/db', () => ({
	get db() {
		return current.db;
	}
}));
vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' }))
}));
vi.mock('$lib/server/participation', () => ({ recordParticipation: vi.fn(async () => {}) }));
vi.mock('$lib/server/tasks/discord', () => ({
	announceNew: vi.fn(async () => {}),
	announceFinished: vi.fn(async () => {})
}));

const q = await import('./queries');
const svc = await import('./service');

const MEMBER = JSON.stringify([ROLE_GROUPS.member]);
const STEWARD = JSON.stringify([ROLE_GROUPS.member, ROLE_GROUPS.steward]);
const T0 = new Date('2026-12-14T10:00:00Z');
const DAY = 86_400_000;

beforeEach(() => {
	current = createTestDb();
});

const db = () => current.db;

describe('listTasks', () => {
	it('puts takeable tasks under For you and late ones under Running late', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const me = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const jonas = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const free = await seedTask(db(), { creatorId: p.id });
		const late = await seedTask(db(), { creatorId: p.id, state: 'overdue', assigneeId: jonas.id });
		const busy = await seedTask(db(), { creatorId: p.id, state: 'taken', assigneeId: jonas.id });
		const tooHigh = await seedTask(db(), { creatorId: p.id, whoCanTake: 'experienced' });

		const list = q.listTasks(q.getViewer(me.id));
		expect(list.forYou.map((c) => c.id)).toEqual([free.id]);
		expect(list.runningLate.map((c) => c.id)).toEqual([late.id]);
		expect(list.runningLate[0].actions).toContain('request_takeover');
		expect(list.someoneOn.map((c) => c.id)).toEqual([busy.id]);
		expect(list.forYou.map((c) => c.id)).not.toContain(tooHigh.id);
		expect(list.mine).toEqual([]);
	});

	it('shows a task with steps as one card with every step', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 400 });
		const me = await seedUser(db(), { groups: MEMBER, xp: 0 });
		const step = {
			title: 'A step title',
			descriptionMd: 'What this step involves.',
			deliverable: 'Done.',
			size: 'easy'
		};
		const created = svc.createTask(
			p.id,
			{ title: 'Plan the meetup', steps: [step, { ...step, startsAfter: [0] }] },
			T0
		);

		const list = q.listTasks(q.getViewer(me.id));
		expect(list.forYou).toHaveLength(1);
		const group = list.forYou[0] as import('$lib/tasks/view').GroupCard;
		expect(group.title).toBe('Plan the meetup');
		expect(group.bonusEco).toBe(20);
		expect(group.steps.map((s) => s.waitsFor)).toEqual([[], [1]]);
		expect(group.steps[1].id).toBe(created.taskIds[1]);
	});

	it('lists work for a reviewer to check, never their own', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const r = await seedUser(db(), { groups: MEMBER, xp: 400 });
		const a = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const t = await seedTask(db(), { creatorId: p.id, state: 'in_review', assigneeId: a.id });
		const own = await seedTask(db(), { creatorId: r.id, state: 'in_review', assigneeId: a.id });
		expect(q.listTasks(q.getViewer(r.id)).toReview.map((c) => c.id)).toEqual([t.id]);
		expect(own.id).not.toBe(t.id);
	});
});

describe('taskDetail', () => {
	it('tells the story of a task in everyday words', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 100, name: 'Maya' });
		const a = await seedUser(db(), { groups: MEMBER, xp: 0, name: 'Jonas' });
		const r = await seedUser(db(), { groups: STEWARD, name: 'Lea' });
		const t = await seedTask(db(), { creatorId: p.id });
		svc.takeTask(a.id, t.id, T0);
		svc.submitWork(
			a.id,
			t.id,
			{ bodyMd: 'Here is all of it, done.', links: [], images: ['abc.webp'] },
			new Date(T0.getTime() + DAY)
		);
		svc.approveTask(r.id, t.id, '', new Date(T0.getTime() + 2 * DAY));

		const d = q.taskDetail(t.id, q.getViewer(r.id))!;
		expect(d.history.map((h) => h.text)).toEqual([
			'Jonas took it',
			'Jonas sent in their work',
			'Lea said it looks good'
		]);
		expect(d.proofs[0]).toMatchObject({ images: ['abc.webp'], onTime: true });
		expect(d.approval?.reviewer?.name).toBe('Lea');
		expect(q.proofListsImage(t.id, 'abc.webp')).toBe(true);
		expect(q.proofListsImage(t.id, 'other.webp')).toBe(false);
	});

	it('returns null for an unknown task', async () => {
		const me = await seedUser(db());
		expect(q.taskDetail('nope', q.getViewer(me.id))).toBeNull();
	});
});

describe('to-dos', () => {
	it('lists review, changes, takeover and overdue items for the right people', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const jonas = await seedUser(db(), { groups: MEMBER, xp: 100, name: 'Jonas' });
		const lea = await seedUser(db(), { groups: MEMBER, xp: 100, name: 'Lea' });
		const r = await seedUser(db(), { groups: STEWARD });
		await seedTask(db(), { creatorId: p.id, state: 'in_review', assigneeId: jonas.id });
		await seedTask(db(), {
			creatorId: p.id,
			state: 'changes_requested',
			assigneeId: jonas.id,
			dueAt: T0
		});
		await seedTask(db(), {
			creatorId: p.id,
			state: 'overdue',
			assigneeId: jonas.id,
			dueAt: T0,
			takeoverRequestedBy: lea.id,
			takeoverRequestedAt: T0
		});
		await seedTask(db(), { creatorId: p.id, state: 'overdue', assigneeId: jonas.id, dueAt: T0 });

		expect(
			q
				.taskTodoSources(q.getViewer(jonas.id))
				.map((t) => t.kind)
				.sort()
		).toEqual(['task_changes', 'task_overdue', 'task_takeover']);
		const takeover = q
			.taskTodoSources(q.getViewer(jonas.id))
			.find((t) => t.kind === 'task_takeover')!;
		expect(takeover.other).toBe('Lea');
		expect(q.taskTodoSources(q.getViewer(r.id)).map((t) => t.kind)).toEqual(['task_review']);
		expect(q.taskTodoSources(q.getViewer(lea.id))).toEqual([]);
	});

	it('lists work with nobody assigned, and drops it once you checked it', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 100 });
		const r = await seedUser(db(), { groups: STEWARD });
		// An imported task: in review, no assignee, two approvals needed.
		const t = await seedTask(db(), {
			creatorId: p.id,
			state: 'in_review',
			assigneeId: null,
			reviewsRequired: 2
		});
		expect(q.taskTodoSources(q.getViewer(r.id)).map((x) => x.kind)).toEqual(['task_review']);

		db()
			.insert(schema.taskProofs)
			.values({ id: 'pr1', taskId: t.id, bodyMd: 'Done, see the photos.', createdAt: T0 })
			.run();
		db()
			.insert(schema.taskReviews)
			.values({
				id: 'rv1',
				taskId: t.id,
				proofId: 'pr1',
				reviewerId: r.id,
				decision: 'approve',
				createdAt: T0
			})
			.run();
		expect(q.taskTodoSources(q.getViewer(r.id))).toEqual([]);
		expect(q.taskDetail(t.id, q.getViewer(r.id))!.actions).not.toContain('approve');
	});
});

describe('monthBoard', () => {
	it('counts task, bonus, grant and video XP this month, never imports', async () => {
		const a = await seedUser(db(), { name: 'Ana' });
		const b = await seedUser(db(), { name: 'Ben' });
		const now = new Date('2026-12-20T12:00:00Z');
		const row = (userId: string, kind: schema.LedgerKind, xp: number, createdAt: Date) => ({
			userId,
			kind,
			xp,
			sourceType: 't',
			sourceId: crypto.randomUUID(),
			createdAt
		});
		db()
			.insert(schema.ledgerEntries)
			.values([
				row(a.id, 'task_reward', 150, new Date('2026-12-02T00:00:00Z')),
				row(a.id, 'grant', 30, new Date('2026-12-03T00:00:00Z')),
				row(a.id, 'task_reward', 999, new Date('2026-11-30T23:59:00Z')),
				row(b.id, 'import', 5000, new Date('2026-12-05T00:00:00Z'))
			])
			.run();
		const board = q.monthBoard(b.id, now);
		expect(board.top).toEqual([expect.objectContaining({ name: 'Ana', xp: 180, rank: 1 })]);
		expect(board.self).toBeNull();
		expect(board.month).toBe('December');
	});
});

describe('audienceCounts', () => {
	it('counts who could take each kind of task today', async () => {
		await seedUser(db(), { groups: '[]', xp: 0 });
		await seedUser(db(), { groups: MEMBER, xp: 100 });
		await seedUser(db(), { groups: MEMBER, xp: 400 });
		await seedUser(db(), { groups: STEWARD, xp: 0 });
		await seedUser(db(), { groups: MEMBER, xp: 400, membershipStatus: 'exited' });
		expect(q.audienceCounts()).toEqual({
			everyone: 4,
			some_experience: 3,
			experienced: 2,
			steward: 1,
			admin: 0
		});
	});
});

describe('boosts and thanks on the board', () => {
	const at = (days: number) => new Date(T0.getTime() + days * DAY);
	const proof = { bodyMd: 'Here is all of it, done.', links: [], images: [] };

	it('puts boosted tasks first in For you, newest first within each half', async () => {
		const p = await seedUser(db(), { groups: MEMBER });
		const me = await seedUser(db(), { groups: MEMBER, eco: 500 });
		const ids = [];
		for (const d of [0, 1, 2, 3])
			ids.push((await seedTask(db(), { creatorId: p.id, createdAt: at(d) })).id);
		svc.boostTask(me.id, ids[0], 100, undefined, at(4));
		svc.boostTask(me.id, ids[1], 25, undefined, at(4));
		svc.boostTask(me.id, ids[1], 25, undefined, at(4));

		const list = q.listTasks(q.getViewer(me.id));
		expect(list.forYou.map((c) => c.id)).toEqual([ids[1], ids[0], ids[3], ids[2]]);
		expect(list.forYou[0]).toMatchObject({ boostEco: 50, boosterCount: 1 });
	});

	it('counts a task with steps as boosted only for a step you can take', async () => {
		const p = await seedUser(db(), { groups: MEMBER, xp: 400, eco: 500 });
		const me = await seedUser(db(), { groups: MEMBER });
		const step = {
			title: 'A step title',
			descriptionMd: 'What this step involves.',
			deliverable: 'Step done.',
			size: 'easy'
		};
		const g = svc.createTask(
			p.id,
			{
				title: 'Two steps',
				steps: [
					{ ...step, startsAfter: [] },
					{ ...step, startsAfter: [0] }
				]
			},
			at(0)
		);
		const newer = await seedTask(db(), { creatorId: p.id, createdAt: at(1) });
		const order = () => q.listTasks(q.getViewer(me.id)).forYou.map((c) => c.id);

		svc.boostTask(p.id, g.taskIds[1], 25, undefined, at(2));
		expect(order()).toEqual([newer.id, g.groupId]);
		svc.boostTask(p.id, g.taskIds[0], 25, undefined, at(2));
		expect(order()).toEqual([g.groupId, newer.id]);
	});

	it('names who boosted, in the history and once it is paid', async () => {
		const p = await seedUser(db(), { groups: MEMBER, name: 'Maya' });
		const ana = await seedUser(db(), { groups: MEMBER, name: 'Ana', eco: 100 });
		const tomas = await seedUser(db(), { groups: MEMBER, name: 'Tomás', eco: 100 });
		const jonas = await seedUser(db(), { groups: MEMBER, name: 'Jonas' });
		const r = await seedUser(db(), { groups: STEWARD, name: 'Lea' });
		const t = await seedTask(db(), { creatorId: p.id });
		svc.boostTask(ana.id, t.id, 25, undefined, at(0));
		svc.boostTask(tomas.id, t.id, 25, undefined, at(0.1));
		svc.takeTask(jonas.id, t.id, at(1));
		svc.boostTask(ana.id, t.id, 25, undefined, at(1.1));

		const live = q.taskDetail(t.id, q.getViewer(r.id))!;
		expect(live.history.map((h) => h.text)).toEqual([
			'Ana and Tomás boosted it, 25 ECO each',
			'Jonas took it',
			'Ana boosted it, 25 ECO'
		]);
		expect(live.boosters.map((b) => [b.person.name, b.eco])).toEqual([
			['Ana', 50],
			['Tomás', 25]
		]);
		expect(live).toMatchObject({ boostEco: 75, boosterCount: 2 });

		svc.submitWork(jonas.id, t.id, proof, at(2));
		svc.approveTask(r.id, t.id, '', at(3));
		const done = q.taskDetail(t.id, q.getViewer(r.id))!;
		expect(done.boostEco).toBe(75);
		expect(done.actions).toContain('thank');
		expect(q.taskDetail(t.id, q.getViewer(jonas.id))!.actions).not.toContain('thank');

		db()
			.update(schema.user)
			.set({ membershipStatus: 'exited' })
			.where(eq(schema.user.id, jonas.id))
			.run();
		expect(q.taskDetail(t.id, q.getViewer(r.id))!.actions).not.toContain('thank');
	});

	it('shows no boost on a cancelled task, and what went back', async () => {
		const p = await seedUser(db(), { groups: MEMBER });
		const ana = await seedUser(db(), { groups: MEMBER, eco: 100 });
		const gone = await seedUser(db(), { groups: MEMBER, eco: 100 });
		const s = await seedUser(db(), { groups: STEWARD });
		const t = await seedTask(db(), { creatorId: p.id });
		svc.boostTask(ana.id, t.id, 50, undefined, at(0));
		svc.boostTask(gone.id, t.id, 25, undefined, at(0));
		db()
			.update(schema.user)
			.set({ membershipStatus: 'exited' })
			.where(eq(schema.user.id, gone.id))
			.run();
		svc.cancelTask(s.id, t.id, 'Not needed', at(1));
		const d = q.taskDetail(t.id, q.getViewer(s.id))!;
		expect(d).toMatchObject({ boostEco: 0, boosters: [], cancel: { boostsReturned: 50 } });

		svc.reopenTask(s.id, t.id, at(2));
		expect(q.taskDetail(t.id, q.getViewer(s.id))!.boostEco).toBe(25);
	});

	it('counts the people who said thanks, each once and without hidden ones', async () => {
		const p = await seedUser(db(), { groups: MEMBER });
		const [ana, tomas] = [await seedUser(db(), {}), await seedUser(db(), {})];
		const t = await seedTask(db(), { creatorId: p.id, state: 'done', assigneeId: p.id });
		const row = (fromUserId: string, hiddenAt: Date | null = null) => ({
			fromUserId,
			toUserId: p.id,
			note: 'Thank you',
			taskId: t.id,
			hiddenAt
		});
		db()
			.insert(schema.thanks)
			.values([row(ana.id), row(ana.id), row(tomas.id, T0)])
			.run();
		expect(q.listTasks(q.getViewer(ana.id)).done[0].thankedBy).toBe(1);
	});
});
