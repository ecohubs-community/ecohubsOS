import { beforeEach, describe, expect, it, vi } from 'vitest';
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
