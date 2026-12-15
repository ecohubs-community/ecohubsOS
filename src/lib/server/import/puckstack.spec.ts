/**
 * The Puckstack importer against a small Puckstack database with Puckstack's
 * real schema, the shared target fixture, and in-memory storage standing in
 * for both MinIO (source) and SeaweedFS (target).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, seedUser } from '../test/fixture';
import { createMemoryStorage, type MemoryStorage } from '../test/memory-storage';
import { createPuckstackDb, type PuckstackFixture } from '../test/puckstack-fixture';
import { jpeg, png, webpExtended } from '../test/image-fixtures';
import { LIMITS } from '$lib/tasks/validation';
import {
	BOARD_LIMITS,
	audienceForLevel,
	dirImageSource,
	formatReport,
	importPuckstack,
	mapAction,
	mapState,
	orderSteps,
	parseMetadata,
	proofSourceKey,
	sizeForReward,
	storageImageSource,
	targetImageName,
	type PuckstackImportOptions
} from './puckstack';

const T0 = 1_765_000_000;
const DAY = 86_400;
const NOW = T0 + 40 * DAY;
const PUBLIC = 'https://files.puckstack.example/puckstack';

let ps: PuckstackFixture;
let target: ReturnType<typeof createTestDb>;
let source: MemoryStorage;
let bucket: MemoryStorage;
let ana: { id: string };
let ben: { id: string };

type Row = Record<string, unknown>;

function run(over: Partial<PuckstackImportOptions> = {}) {
	return importPuckstack({
		puckstack: ps.db,
		target: target.client,
		workspaceSlug: 'ecohubs',
		images: { source: storageImageSource(source), target: bucket },
		dryRun: false,
		daysToFinish: 7,
		now: NOW,
		...over
	});
}

const task = (id: string) =>
	target.client.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row;
const all = (sql: string, ...params: unknown[]) =>
	target.client.prepare(sql).all(...params) as Row[];
const countOf = (table: string) =>
	(target.client.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

/** A proof image in Puckstack's bucket, and the URL its history row holds. */
function sourceImage(taskId: string, name: string, bytes = webpExtended(1280, 960)) {
	const key = `proof/ws-eco/${taskId}/${name}-proof.webp`;
	source.objects.set(key, { bytes, contentType: 'image/webp' });
	return { key, url: `${PUBLIC}/${key}` };
}

beforeEach(async () => {
	ps = createPuckstackDb(T0)
		.user('p-ana', 'Ana', 'ana@puckstack.example')
		.user('p-ben', 'Ben', 'Ben@Example.com')
		.user('p-cy', 'Cy &amp; Co', 'cy@example.com')
		.user('p-dee', 'Dee', 'dee@example.com')
		.user('p-tess', 'Tess', null)
		.workspace('ws-eco', 'ecohubs', 'p-ana')
		.workspace('ws-test', 'testo', 'p-tess');
	target = createTestDb();
	source = createMemoryStorage();
	bucket = createMemoryStorage();
	ana = await seedUser(target.db, { puckstackUserId: 'p-ana', email: 'ana@ecohubs.example' });
	ben = await seedUser(target.db, { puckstackUserId: null, email: 'ben@example.com' });
	// Has Cy's email but is someone else in Puckstack.
	await seedUser(target.db, { puckstackUserId: 'p-other', email: 'cy@example.com' });
});

describe('pure rules', () => {
	it('sizes by Puckstack thresholds, Epic becoming Hard', () => {
		expect([10, 50, 51, 150, 151, 350, 351, 600, 601, 1000].map(sizeForReward)).toEqual([
			'trivial',
			'trivial',
			'easy',
			'easy',
			'medium',
			'medium',
			'hard',
			'hard',
			'hard',
			'hard'
		]);
	});

	it('maps levels to who can work on it', () => {
		expect([null, 0, 1, 2, 5].map(audienceForLevel)).toEqual([
			'everyone',
			'everyone',
			'some_experience',
			'experienced',
			'experienced'
		]);
	});

	it('maps every Puckstack state and refuses unknown ones', () => {
		expect(
			Object.fromEntries(
				[
					'draft',
					'open',
					'taken',
					'overdue',
					'proof_submitted',
					'disputed',
					'rejected',
					'approved',
					'archived',
					'cancelled'
				].map((s) => [s, mapState(s)])
			)
		).toEqual({
			draft: 'open',
			open: 'open',
			taken: 'taken',
			overdue: 'overdue',
			proof_submitted: 'in_review',
			disputed: 'in_review',
			rejected: 'changes_requested',
			approved: 'done',
			archived: 'archived',
			cancelled: 'cancelled'
		});
		expect(mapState('weird')).toBeNull();
	});

	it('renames history actions the board shows and prefixes the rest', () => {
		expect(mapAction('proof_submitted')).toBe('submitted');
		expect(mapAction('takeover_completed')).toBe('taken_over');
		expect(mapAction('abandoned')).toBe('given_back');
		expect(mapAction('quest_completed')).toBe('puckstack_quest_completed');
	});

	it('decodes double-encoded metadata', () => {
		expect(parseMetadata(JSON.stringify(JSON.stringify({ a: 1 })))).toEqual({ a: 1 });
		expect(parseMetadata('{"a":2}')).toEqual({ a: 2 });
		expect(parseMetadata('not json')).toEqual({});
		expect(parseMetadata(null)).toEqual({});
		expect(parseMetadata('"[1]"')).toEqual({});
	});

	it('takes the bucket key from proof/ on and refuses anything odd', () => {
		expect(proofSourceKey(`${PUBLIC}/proof/ws/t/abc-proof.webp?x=1`)).toBe(
			'proof/ws/t/abc-proof.webp'
		);
		expect(proofSourceKey('proof/ws/t/a.webp')).toBe('proof/ws/t/a.webp');
		expect(proofSourceKey('https://x.example/other/a.webp')).toBeNull();
		expect(proofSourceKey('https://x.example/proof/../secret')).toBeNull();
		expect(proofSourceKey('https://x.example/proof/a b.webp')).toBeNull();
	});

	it('names a stored image after its source key, the same every time', () => {
		const name = targetImageName('proof/ws/t/a.webp', 'webp');
		expect(name).toMatch(/^[0-9a-f]{32}\.webp$/);
		expect(targetImageName('proof/ws/t/a.webp', 'webp')).toBe(name);
		expect(targetImageName('proof/ws/t/b.webp', 'webp')).not.toBe(name);
	});

	it('orders steps so prerequisites come first, then by sequence, time and insertion', () => {
		const step = (id: string, sequence: number | null, rowid: number) => ({
			id,
			sequence,
			created_at: T0,
			rowid
		});
		const ids = (r: { steps: { id: string }[] }) => r.steps.map((s) => s.id);
		// Older quests have no sequence: insertion order decides.
		expect(ids(orderSteps([step('b', null, 2), step('a', null, 1)], new Map()))).toEqual([
			'a',
			'b'
		]);
		expect(ids(orderSteps([step('a', 1, 1), step('b', 0, 2)], new Map()))).toEqual(['b', 'a']);
		// A dependency outranks the sequence.
		expect(ids(orderSteps([step('w', 0, 1), step('r', 1, 2)], new Map([['w', ['r']]])))).toEqual([
			'r',
			'w'
		]);
		expect(
			orderSteps(
				[step('a', 0, 1), step('b', 1, 2)],
				new Map([
					['a', ['b']],
					['b', ['a']]
				])
			)
		).toEqual({
			steps: [step('a', 0, 1), step('b', 1, 2)],
			cyclic: true
		});
	});

	it('reads a local mirror and never outside it', async () => {
		const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
		const { join } = await import('node:path');
		const { tmpdir } = await import('node:os');
		const dir = mkdtempSync(join(tmpdir(), 'ps-images-'));
		mkdirSync(join(dir, 'proof', 'ws'), { recursive: true });
		writeFileSync(join(dir, 'proof', 'ws', 'a.webp'), Buffer.from([1, 2, 3]));
		const src = dirImageSource(dir);
		expect(await src.get('proof/ws/a.webp')).toEqual(new Uint8Array([1, 2, 3]));
		expect(await src.get('proof/ws/missing.webp')).toBeNull();
		expect(await src.get('../../etc/passwd')).toBeNull();
	});
});

describe('importPuckstack: scope and identity', () => {
	it('imports only our workspace, keeping Puckstack ids as ids and legacy ids', async () => {
		ps.task({ id: 'T-OURS', creator: 'p-ana', title: 'Ours' }).task({
			id: 'T-TEST',
			creator: 'p-tess',
			workspace: 'ws-test'
		});

		const report = await run();

		expect(report.problems).toEqual([]);
		expect(all('SELECT id, legacy_puckstack_id, title FROM tasks')).toEqual([
			{ id: 'T-OURS', legacy_puckstack_id: 'T-OURS', title: 'Ours' }
		]);
		expect(
			all("SELECT action, actor_id, created_at FROM task_events WHERE id = 'imported-T-OURS'")
		).toEqual([{ action: 'imported', actor_id: null, created_at: NOW }]);
	});

	it('stops on an unknown workspace before writing', async () => {
		await expect(run({ workspaceSlug: 'nope' })).rejects.toThrow(
			'No Puckstack workspace with slug "nope"'
		);
		expect(countOf('tasks')).toBe(0);
	});

	it('matches by Puckstack id, then email, never onto someone linked elsewhere', async () => {
		ps.task({ id: 'T1', creator: 'p-ana', assignee: 'p-ben', state: 'approved' })
			.task({ id: 'T2', creator: 'p-cy', assignee: 'p-cy', state: 'approved' })
			.history('T2', 'approved', 'p-ana', T0 + 5);

		const report = await run();

		expect(report.problems).toEqual([]);
		expect(task('T1')).toMatchObject({
			creator_id: ana.id,
			assignee_id: ben.id,
			legacy_creator_name: null,
			legacy_assignee_name: null
		});
		expect(task('T2')).toMatchObject({
			creator_id: null,
			assignee_id: null,
			legacy_creator_name: 'Cy & Co',
			legacy_assignee_name: 'Cy & Co'
		});
		const people = Object.fromEntries(report.people.map((p) => [p.puckstackId, p.how]));
		expect(people).toEqual({
			'p-ana': 'matched by Puckstack id',
			'p-ben': 'matched by email',
			'p-cy': 'unmatched: The user with this email is linked to another Puckstack id'
		});
		const text = formatReport(report);
		expect(text).not.toMatch(/@/);
	});

	it('refuses a held task whose assignee has no account', async () => {
		ps.task({ id: 'T1', creator: 'p-ana', assignee: 'p-dee', state: 'taken' }).deadline(
			'T1',
			T0 + 7 * DAY
		);

		const report = await run();

		expect(report.problems).toEqual([
			expect.stringContaining(
				'T1 "Task T1": taken but its assignee (Dee (unmatched)) has no ecohubsOS account'
			)
		]);
		expect(report.rolledBack).toBe(true);
		expect(countOf('tasks')).toBe(0);
	});

	it('imports an in-review task whose assignee has no account, and lists it', async () => {
		ps.task({ id: 'T1', creator: 'p-ana', assignee: 'p-dee', state: 'proof_submitted' })
			.history('T1', 'taken', 'p-dee', T0 + 10)
			.history('T1', 'proof_submitted', 'p-dee', T0 + 20, {
				description: 'Done',
				links: [],
				images: []
			});

		const report = await run();

		expect(report.problems).toEqual([]);
		expect(task('T1')).toMatchObject({
			state: 'in_review',
			assignee_id: null,
			legacy_assignee_name: 'Dee'
		});
		expect(report.checkByHand).toEqual([
			expect.stringContaining('T1 "Task T1": proof_submitted → in_review')
		]);
	});
});

describe('importPuckstack: states and derived fields', () => {
	it('maps each state with its dates', async () => {
		ps.task({ id: 'OPEN', creator: 'p-ana' })
			.task({ id: 'TAKEN', creator: 'p-ana', assignee: 'p-ben', state: 'taken' })
			.deadline('TAKEN', T0 + 8 * DAY, 1.25, T0 + DAY)
			.history('TAKEN', 'taken', 'p-ben', T0 + DAY)
			.task({
				id: 'OVERDUE',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'overdue',
				takeoverBy: 'p-ana',
				takeoverAt: T0 + 9 * DAY
			})
			.deadline('OVERDUE', T0 + 8 * DAY, 1.25, T0 + DAY)
			.history('OVERDUE', 'taken', 'p-ben', T0 + DAY)
			.history('OVERDUE', 'deadline_missed', null, T0 + 8 * DAY)
			.task({
				id: 'DONE',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'approved',
				updatedAt: T0 + 6 * DAY
			})
			.history('DONE', 'approved', 'p-ana', T0 + 5 * DAY)
			.task({
				id: 'RESOLVED',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'approved',
				updatedAt: T0 + 9 * DAY
			})
			.history('RESOLVED', 'dispute_resolved', 'p-ana', T0 + 4 * DAY, {
				outcome: 'return_to_proof'
			})
			.history('RESOLVED', 'dispute_resolved', 'p-ana', T0 + 6 * DAY, {
				outcome: 'approve_task'
			})
			.task({ id: 'ARCH', creator: 'p-ana', state: 'archived', updatedAt: T0 + 3 * DAY })
			.task({ id: 'CANC', creator: 'p-ana', state: 'cancelled' });

		const report = await run();

		expect(report.problems).toEqual([]);
		expect(task('OPEN')).toMatchObject({
			state: 'open',
			assignee_id: null,
			taken_at: null,
			due_at: null
		});
		expect(task('TAKEN')).toMatchObject({
			state: 'taken',
			assignee_id: ben.id,
			taken_at: T0 + DAY,
			due_at: T0 + 8 * DAY,
			bonus_earned: 0,
			went_overdue: 0,
			takeover_requested_by: null
		});
		expect(task('OVERDUE')).toMatchObject({
			state: 'overdue',
			went_overdue: 1,
			bonus_earned: 0,
			takeover_requested_by: ana.id,
			takeover_requested_at: T0 + 9 * DAY
		});
		expect(task('DONE')).toMatchObject({
			state: 'done',
			completed_at: T0 + 5 * DAY,
			assignee_id: ben.id
		});
		// Approved by resolving a dispute: no `approved` row, so the resolution's date.
		expect(task('RESOLVED')).toMatchObject({ state: 'done', completed_at: T0 + 6 * DAY });
		expect(task('ARCH')).toMatchObject({ state: 'archived', archived_at: T0 + 3 * DAY });
		expect(task('CANC')).toMatchObject({ state: 'cancelled' });
		expect(report.counts.source).toEqual({
			approved: 2,
			archived: 1,
			cancelled: 1,
			open: 1,
			overdue: 1,
			taken: 1
		});
		expect(report.counts.target).toEqual({
			archived: 1,
			cancelled: 1,
			done: 2,
			open: 1,
			overdue: 1,
			taken: 1
		});
		expect(report.checkByHand).toHaveLength(2);
	});

	it('sets the bonus for a proof on time and not for a late one', async () => {
		for (const [id, late] of [
			['ONTIME', false],
			['LATE', true]
		] as const) {
			// Late: the scheduler dropped the bonus, then took the 10% penalty.
			ps.task({
				id,
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'approved',
				rewardCurrent: late ? 90 : 125
			})
				.deadline(id, T0 + 7 * DAY, 1.25, T0)
				.history(id, 'taken', 'p-ben', T0);
			if (late) ps.history(id, 'deadline_missed', null, T0 + 7 * DAY);
			ps.history(id, 'proof_submitted', 'p-ben', late ? T0 + 8 * DAY : T0 + 5 * DAY, {
				description: 'x',
				links: [],
				images: []
			}).history(id, 'approved', 'p-ana', T0 + 9 * DAY);
		}

		await run();

		expect(task('ONTIME')).toMatchObject({
			bonus_earned: 1,
			went_overdue: 0,
			due_at: T0 + 7 * DAY,
			submitted_at: T0 + 5 * DAY
		});
		expect(task('LATE')).toMatchObject({
			bonus_earned: 0,
			went_overdue: 1,
			submitted_at: T0 + 8 * DAY
		});
	});

	it('gives no bonus once Puckstack dropped it or before an earlier take', async () => {
		ps.task({ id: 'FLAT', creator: 'p-ana', assignee: 'p-ben', state: 'approved' })
			.deadline('FLAT', T0 + 7 * DAY, 1, T0)
			.history('FLAT', 'taken', 'p-ben', T0)
			.history('FLAT', 'proof_submitted', 'p-ben', T0 + DAY, {})
			.task({
				id: 'RETAKEN',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'proof_submitted',
				rewardCurrent: 125
			})
			.history('RETAKEN', 'taken', 'p-ana', T0)
			.history('RETAKEN', 'deadline_missed', null, T0 + 7 * DAY)
			.history('RETAKEN', 'takeover_completed', 'p-ben', T0 + 10 * DAY, {
				previousAssigneeId: 'p-ana',
				newAssigneeId: 'p-ben'
			})
			.deadline('RETAKEN', T0 + 17 * DAY, 1.25, T0 + 10 * DAY)
			.history('RETAKEN', 'proof_submitted', 'p-ben', T0 + 12 * DAY, {});

		await run();

		expect(task('FLAT')).toMatchObject({ bonus_earned: 0 });
		// The missed deadline belongs to the earlier holder.
		expect(task('RETAKEN')).toMatchObject({
			bonus_earned: 1,
			went_overdue: 0,
			taken_at: T0 + 10 * DAY
		});
	});

	it('keeps the bonus of a take without a deadline, but only once proof is in', async () => {
		// Puckstack: ×1.25 for 3 days after a take without a deadline.
		ps.task({
			id: 'QUICK',
			creator: 'p-ana',
			assignee: 'p-ben',
			state: 'proof_submitted',
			rewardCurrent: 125
		})
			.history('QUICK', 'taken', 'p-ben', T0)
			.history('QUICK', 'proof_submitted', 'p-ben', T0 + 2 * DAY, {})
			.task({
				id: 'SLOW',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'proof_submitted',
				rewardCurrent: 100
			})
			.history('SLOW', 'taken', 'p-ben', T0)
			.history('SLOW', 'proof_submitted', 'p-ben', T0 + 5 * DAY, {})
			.task({
				id: 'NOPROOF',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'taken',
				rewardCurrent: 125
			})
			.deadline('NOPROOF', NOW + DAY, 1.25, T0)
			.history('NOPROOF', 'taken', 'p-ben', T0);

		await run();

		expect(task('QUICK')).toMatchObject({ bonus_earned: 1, due_at: null });
		expect(task('SLOW')).toMatchObject({ bonus_earned: 0 });
		expect(task('NOPROOF')).toMatchObject({ bonus_earned: 0, due_at: NOW + DAY });
	});

	it('gives a rejected task 7 fresh days and lists it', async () => {
		ps.task({
			id: 'REJ',
			creator: 'p-ana',
			assignee: 'p-ben',
			state: 'rejected',
			rewardCurrent: 125
		})
			.deadline('REJ', T0 + 7 * DAY)
			.history('REJ', 'taken', 'p-ben', T0)
			.history('REJ', 'proof_submitted', 'p-ben', T0 + DAY, { description: 'first go' })
			.history('REJ', 'rejected', 'p-ana', T0 + 2 * DAY, { totalRejections: 1 });

		const report = await run();

		expect(task('REJ')).toMatchObject({
			state: 'changes_requested',
			assignee_id: ben.id,
			due_at: NOW + 7 * DAY,
			bonus_earned: 1
		});
		expect(report.checkByHand).toEqual([
			expect.stringContaining('REJ "Task REJ": rejected → changes_requested')
		]);
		expect(all("SELECT action FROM task_events WHERE task_id = 'REJ' ORDER BY created_at")).toEqual(
			[
				{ action: 'taken' },
				{ action: 'submitted' },
				{ action: 'changes_requested' },
				{ action: 'imported' }
			]
		);
	});

	it('turns a dispute into a review with the reason as a comment', async () => {
		ps.task({ id: 'DIS', creator: 'p-ana', assignee: 'p-ben', state: 'disputed' })
			.deadline('DIS', T0 + 7 * DAY)
			.history('DIS', 'taken', 'p-ben', T0)
			.history('DIS', 'proof_submitted', 'p-ben', T0 + DAY, {})
			.dispute('DIS', 'p-ana', 'An old one', T0 + DAY, T0 + DAY + 5, 'D-OLD')
			.dispute('DIS', 'p-ana', 'The photos show another garden', T0 + 2 * DAY, null, 'D-OPEN');

		await run();

		expect(task('DIS')).toMatchObject({ state: 'in_review' });
		expect(all("SELECT id, user_id, body_md FROM task_comments WHERE task_id = 'DIS'")).toEqual([
			{
				id: 'D-OPEN',
				user_id: ana.id,
				body_md: 'Raised a dispute in Puckstack: The photos show another garden'
			}
		]);
	});

	it('gives a taken task with no deadline of its own 7 days from the import', async () => {
		// No deadline row: Puckstack never makes it overdue.
		ps.task({ id: 'NODL', creator: 'p-ana', assignee: 'p-ben', state: 'taken' })
			.history('NODL', 'taken', 'p-ben', T0 + DAY)
			// A quest step's deadline, set when the quest was made, passed before the
			// step was taken: Puckstack's scheduler ignores it.
			.task({ id: 'STALE', creator: 'p-ana', assignee: 'p-ben', state: 'taken' })
			.deadline('STALE', T0 + 2 * DAY, 1.5, T0)
			.history('STALE', 'taken', 'p-ben', T0 + 10 * DAY);

		const report = await run();

		expect(task('NODL')).toMatchObject({ due_at: NOW + 7 * DAY, taken_at: T0 + DAY });
		expect(task('STALE')).toMatchObject({
			state: 'taken',
			due_at: NOW + 7 * DAY,
			taken_at: T0 + 10 * DAY,
			went_overdue: 0
		});
		expect(report.warnings).toEqual([
			expect.stringContaining(
				'NODL "Task NODL": taken without a deadline row; due 7 days from the import'
			),
			expect.stringContaining('STALE "Task STALE": taken after its deadline of')
		]);
	});

	it('keeps the promised reward and maps the level', async () => {
		ps.task({ id: 'EPIC', creator: 'p-ana', reward: 800, level: 2 }).task({
			id: 'EASY',
			creator: 'p-ana',
			reward: 120
		});

		const report = await run();

		expect(task('EPIC')).toMatchObject({
			size: 'hard',
			reward_eco: 800,
			who_can_take: 'experienced'
		});
		expect(task('EASY')).toMatchObject({ size: 'easy', reward_eco: 120, who_can_take: 'everyone' });
		expect(report.warnings).toEqual([
			expect.stringContaining('Puckstack level 2 became "experienced"')
		]);
	});

	it('converts title, summary, description and deliverable', async () => {
		// An edited title arrives escaped; a summary never edited arrives raw and
		// was shown as written, angle brackets included.
		ps.task({
			id: 'TXT',
			creator: 'p-ana',
			title: 'Fix &amp; oil the gate',
			summary: 'Press <Tab> first',
			description: '<p>The latch is <strong>broken</strong>.</p><script>steal()</script>',
			deliverable: null
		})
			.task({ id: 'RAW', creator: 'p-ana', title: 'Fix <head> meta tags' })
			.task({ id: 'LONG', creator: 'p-ana', description: `<p>${'x'.repeat(5001)}</p>` });

		const report = await run();

		expect(task('TXT')).toMatchObject({
			title: 'Fix & oil the gate',
			description_md: 'Press <Tab> first\n\nThe latch is **broken**.',
			deliverable: ''
		});
		expect(task('RAW')).toMatchObject({ title: 'Fix <head> meta tags' });
		expect(report.warnings).toEqual([
			expect.stringContaining('TXT "Fix & oil the gate": deliverable is 0 characters (5–1000)'),
			expect.stringContaining('LONG "Task LONG": description is 5001 characters (20–5000)')
		]);
	});

	it("checks imported text against the board's own field limits", () => {
		expect(BOARD_LIMITS).toEqual({
			title: LIMITS.title,
			description: LIMITS.description,
			deliverable: LIMITS.deliverable
		});
	});
});

describe('importPuckstack: quests', () => {
	beforeEach(() => {
		ps.quest({
			id: 'Q1',
			title: 'Garden &amp; beds',
			description: '<p>For the <em>spring</em> garden.</p>',
			bonus: 40
		})
			.task({
				id: 'S3',
				creator: 'p-ben',
				quest: 'Q1',
				sequence: 2,
				state: 'draft',
				title: 'Plant'
			})
			.task({
				id: 'S1',
				creator: 'p-ana',
				quest: 'Q1',
				sequence: 0,
				state: 'approved',
				assignee: 'p-ben',
				summary: 'Dig',
				title: 'Dig'
			})
			.task({
				id: 'S2',
				creator: 'p-ana',
				quest: 'Q1',
				sequence: 1,
				state: 'open',
				title: 'Compost'
			})
			.task({ id: 'LONE', creator: 'p-ana' })
			.dependency('Q1', 'S2', 'S1')
			.dependency('Q1', 'S3', 'S2')
			.dependency('Q1', 'S3', 'LONE')
			.questComment('Q1', 'p-ben', 'Count me in', T0 + 3)
			.comment('S1', 'p-ana', 'Started', T0 + 2);
	});

	it('makes a group with ordered steps, dependencies and bonus', async () => {
		const report = await run();

		expect(
			all('SELECT id, title, bonus_eco, created_by, legacy_puckstack_id FROM task_groups')
		).toEqual([
			{
				id: 'Q1',
				title: 'Garden & beds',
				bonus_eco: 40,
				created_by: ana.id,
				legacy_puckstack_id: 'Q1'
			}
		]);
		expect(
			all('SELECT id, step_index, state FROM tasks WHERE group_id = ? ORDER BY step_index', 'Q1')
		).toEqual([
			{ id: 'S1', step_index: 0, state: 'done' },
			{ id: 'S2', step_index: 1, state: 'open' },
			{ id: 'S3', step_index: 2, state: 'open' }
		]);
		expect(
			all('SELECT task_id, depends_on_task_id FROM task_dependencies ORDER BY task_id')
		).toEqual([
			{ task_id: 'S2', depends_on_task_id: 'S1' },
			{ task_id: 'S3', depends_on_task_id: 'S2' }
		]);
		expect(report.warnings).toEqual([
			expect.stringContaining('Dependency S3 → LONE is not between two steps of one quest'),
			expect.stringContaining('S1 "Dig": title is 3 characters (4–100)')
		]);
	});

	it('puts a prerequisite first when the quest has no sequence', async () => {
		ps.quest({ id: 'Q2', title: 'Newsletter', description: 'For the newsletter.' })
			.task({ id: 'WRITE', creator: 'p-ana', quest: 'Q2', title: 'Write' })
			.task({ id: 'RESEARCH', creator: 'p-ana', quest: 'Q2', title: 'Research' })
			.dependency('Q2', 'WRITE', 'RESEARCH');

		await run();

		expect(
			all("SELECT id, step_index FROM tasks WHERE group_id = 'Q2' ORDER BY step_index")
		).toEqual([
			{ id: 'RESEARCH', step_index: 0 },
			{ id: 'WRITE', step_index: 1 }
		]);
		expect(task('RESEARCH').description_md).toMatch(/^For the newsletter\./);
	});

	it('opens step 1 with the quest description and gives it the quest comments', async () => {
		await run();

		expect(task('S1').description_md).toBe(
			'For the *spring* garden.\n\nDig\n\nDo the work described here.'
		);
		expect(task('S2').description_md).toBe('Do the work described here.');
		expect(
			all("SELECT body_md, user_id FROM task_comments WHERE task_id = 'S1' ORDER BY created_at")
		).toEqual([
			{ body_md: 'Started', user_id: ana.id },
			{ body_md: 'Count me in', user_id: ben.id }
		]);
	});

	it('serves an old quest link through the legacy redirect rule (step 1 by step_index)', async () => {
		await run();
		const first = target.client
			.prepare(
				`SELECT t.id FROM task_groups g JOIN tasks t ON t.group_id = g.id
				 WHERE g.legacy_puckstack_id = 'Q1' ORDER BY t.step_index LIMIT 1`
			)
			.get();
		expect(first).toEqual({ id: 'S1' });
	});
});

describe('importPuckstack: history, proofs and images', () => {
	it('imports history with renamed actions and resolved people', async () => {
		ps.task({ id: 'H', creator: 'p-ana', assignee: 'p-ben', state: 'approved' })
			.history('H', 'created', 'p-ana', T0, { ecoReward: 100 }, 'h-created')
			.history('H', 'taken', 'p-ana', T0 + 1, { deadline: '', rewardMultiplier: 1.25 }, 'h-taken')
			.history(
				'H',
				'handed_over',
				'p-ana',
				T0 + 2,
				{ previousAssigneeId: 'p-ana', newAssigneeId: 'p-ben', penalty: 0 },
				'h-hand'
			)
			.history('H', 'unlocked', 'p-ana', T0 + 3, { unlockedBy: 'X' }, 'h-unlock')
			.history('H', 'approved', 'p-ana', T0 + 4, { totalApprovals: 1 }, 'h-approved');

		await run();

		const events = all(
			"SELECT id, action, actor_id, metadata FROM task_events WHERE task_id = 'H' ORDER BY created_at"
		);
		expect(events.map((e) => [e.id, e.action, e.actor_id])).toEqual([
			['h-created', 'created', ana.id],
			['h-taken', 'taken', ana.id],
			['h-hand', 'handed_over', ana.id],
			['h-unlock', 'puckstack_unlocked', ana.id],
			['h-approved', 'approved', ana.id],
			['imported-H', 'imported', null]
		]);
		expect(JSON.parse(events[2].metadata as string)).toEqual({
			from: ana.id,
			to: ben.id,
			puckstack: {
				action: 'handed_over',
				metadata: { previousAssigneeId: 'p-ana', newAssigneeId: 'p-ben', penalty: 0 }
			}
		});
	});

	it('turns each proof into a proof row with its text, safe links and copied images', async () => {
		const img = sourceImage('P', 'one');
		ps.task({ id: 'P', creator: 'p-ana', assignee: 'p-ben', state: 'approved' })
			.history('P', 'taken', 'p-ben', T0)
			.history(
				'P',
				'proof_submitted',
				'p-ben',
				T0 + DAY,
				{
					description: 'Planted &amp; watered',
					links: ['https://photos.example/a', 'javascript:alert(1)'],
					images: [img.url]
				},
				'h-proof'
			)
			.history('P', 'approved', 'p-ana', T0 + 2 * DAY);

		const report = await run();

		expect(report.problems).toEqual([]);
		const name = targetImageName(img.key, 'webp');
		expect(
			all('SELECT id, task_id, submitted_by, body_md, links, images, created_at FROM task_proofs')
		).toEqual([
			{
				id: 'h-proof',
				task_id: 'P',
				submitted_by: ben.id,
				body_md: 'Planted & watered',
				links: JSON.stringify(['https://photos.example/a']),
				images: JSON.stringify([name]),
				created_at: T0 + DAY
			}
		]);
		expect(bucket.objects.get(`tasks/P/${name}`)).toEqual({
			bytes: source.objects.get(img.key)!.bytes,
			contentType: 'image/webp'
		});
		expect(report.images).toEqual({ copied: 1, wouldCopy: 0, present: 0, leftBehind: 0 });
	});

	it('copies a JPEG as .jpg', async () => {
		const img = sourceImage('J', 'jay', jpeg(800, 600));
		ps.task({ id: 'J', creator: 'p-ana', assignee: 'p-ben', state: 'proof_submitted' }).history(
			'J',
			'proof_submitted',
			'p-ben',
			T0,
			{ images: [img.url] }
		);

		await run();

		expect(bucket.objects.has(`tasks/J/${targetImageName(img.key, 'jpg')}`)).toBe(true);
	});

	it.each([
		['still carries EXIF', webpExtended(800, 600, { metadata: 'exif' }), 'metadata (EXIF or XMP)'],
		['is a PNG', png(100, 100), 'Only WebP or JPEG'],
		['is too large', webpExtended(2000, 1000), '1600 × 1600']
	])('rolls everything back when an image %s', async (_label, bytes, message) => {
		const img = sourceImage('BAD', 'bad', bytes);
		const ok = sourceImage('GOOD', 'good');
		ps.task({ id: 'GOOD', creator: 'p-ana', assignee: 'p-ben', state: 'proof_submitted' })
			.history('GOOD', 'proof_submitted', 'p-ben', T0, { images: [ok.url] })
			.task({ id: 'BAD', creator: 'p-ana', assignee: 'p-ben', state: 'proof_submitted' })
			.history('BAD', 'proof_submitted', 'p-ben', T0, { images: [img.url] });

		const report = await run();

		expect(report.problems).toEqual([expect.stringContaining(message)]);
		expect(report.rolledBack).toBe(true);
		expect(countOf('tasks')).toBe(0);
		expect(bucket.objects.size).toBe(0);
	});

	it('reports an image missing from the source as a problem', async () => {
		ps.task({ id: 'M', creator: 'p-ana', assignee: 'p-ben', state: 'proof_submitted' }).history(
			'M',
			'proof_submitted',
			'p-ben',
			T0,
			{ images: [`${PUBLIC}/proof/ws-eco/M/gone-proof.webp`] }
		);

		const report = await run();

		expect(report.problems).toEqual([expect.stringContaining('not found in the image source')]);
		expect(countOf('tasks')).toBe(0);
	});

	it('imports proofs without images with --no-images and lists what was left', async () => {
		const img = sourceImage('N', 'n');
		ps.task({ id: 'N', creator: 'p-ana', assignee: 'p-ben', state: 'proof_submitted' }).history(
			'N',
			'proof_submitted',
			'p-ben',
			T0,
			{ description: 'Done', images: [img.url, 'https://elsewhere.example/cat.webp'] }
		);

		const report = await run({ images: null });

		expect(report.problems).toEqual([]);
		expect(report.warnings).toEqual([
			expect.stringContaining(
				'image URL not understood (https://elsewhere.example/cat.webp); left behind'
			)
		]);
		expect(all('SELECT images FROM task_proofs')).toEqual([{ images: '[]' }]);
		expect(report.images).toEqual({ copied: 0, wouldCopy: 0, present: 0, leftBehind: 2 });
		expect(formatReport(report)).toContain(`image left behind: ${img.key}`);
		expect(formatReport(report)).toContain('image left behind: https://elsewhere.example/cat.webp');
		expect(bucket.objects.size).toBe(0);
	});
});

describe('importPuckstack: money, reruns, dry runs and the report', () => {
	function seedEverything() {
		const img = sourceImage('A', 'a');
		ps.quest({ id: 'Q', title: 'Quest', bonus: 20 })
			.task({
				id: 'A',
				creator: 'p-ana',
				assignee: 'p-ben',
				state: 'approved',
				quest: 'Q',
				sequence: 0
			})
			.task({ id: 'B', creator: 'p-ana', quest: 'Q', sequence: 1, state: 'draft' })
			.dependency('Q', 'B', 'A')
			.history('A', 'taken', 'p-ben', T0, {}, 'hA1')
			.history(
				'A',
				'proof_submitted',
				'p-ben',
				T0 + DAY,
				{ description: 'ok', images: [img.url] },
				'hA2'
			)
			.history('A', 'approved', 'p-ana', T0 + 2 * DAY, {}, 'hA3')
			.comment('A', 'p-ana', 'Nice', T0 + 3 * DAY, 'cA1')
			.questComment('Q', 'p-ben', 'Joined', T0 + 4, 'qc1');
	}

	it('never writes the ledger or balances', async () => {
		await seedUser(target.db, { eco: 500, xp: 750 });
		seedEverything();

		const report = await run();

		expect(report.problems).toEqual([]);
		expect(countOf('ledger_entries')).toBe(0);
		expect(all('SELECT sum(eco) AS eco, sum(xp) AS xp FROM user')).toEqual([{ eco: 500, xp: 750 }]);
	});

	it('adds nothing on a second run and keeps later edits', async () => {
		seedEverything();
		await run();
		target.client.prepare("UPDATE tasks SET title = 'Edited on the board' WHERE id = 'A'").run();
		const before = [
			'task_groups',
			'tasks',
			'task_dependencies',
			'task_proofs',
			'task_events',
			'task_comments'
		].map(countOf);

		const second = await run();

		expect(second.problems).toEqual([]);
		expect(Object.values(second.rows).every((r) => r.inserted === 0)).toBe(true);
		expect(second.rows).toEqual({
			groups: { inserted: 0, present: 1 },
			tasks: { inserted: 0, present: 2 },
			dependencies: { inserted: 0, present: 1 },
			proofs: { inserted: 0, present: 1 },
			events: { inserted: 0, present: 5 },
			comments: { inserted: 0, present: 2 }
		});
		expect(second.images).toEqual({ copied: 0, wouldCopy: 0, present: 1, leftBehind: 0 });
		expect(
			[
				'task_groups',
				'tasks',
				'task_dependencies',
				'task_proofs',
				'task_events',
				'task_comments'
			].map(countOf)
		).toEqual(before);
		expect(task('A').title).toBe('Edited on the board');
	});

	it('attaches to a task imported earlier under another id', async () => {
		ps.task({ id: 'A', creator: 'p-ana' }).comment('A', 'p-ana', 'Hello', T0 + 1, 'cA');
		const now = Math.floor(Date.now() / 1000);
		target.client
			.prepare(
				`INSERT INTO tasks (id, title, description_md, deliverable, size, reward_eco, created_at, updated_at, legacy_puckstack_id)
				 VALUES ('OTHER', 'Earlier', 'x', 'y', 'easy', 100, ?, ?, 'A')`
			)
			.run(now, now);

		const report = await run();

		expect(report.problems).toEqual([]);
		expect(countOf('tasks')).toBe(1);
		expect(all("SELECT task_id FROM task_comments WHERE id = 'cA'")).toEqual([
			{ task_id: 'OTHER' }
		]);
	});

	it('refuses to write over an unrelated task with the same id', async () => {
		ps.task({ id: 'A', creator: 'p-ana' });
		const now = Math.floor(Date.now() / 1000);
		target.client
			.prepare(
				`INSERT INTO tasks (id, title, description_md, deliverable, size, reward_eco, created_at, updated_at)
				 VALUES ('A', 'Board task', 'x', 'y', 'easy', 100, ?, ?)`
			)
			.run(now, now);

		const report = await run();

		expect(report.problems).toEqual([
			expect.stringContaining('Task A: an ecohubsOS task already has this id')
		]);
	});

	it('writes nothing in a dry run and reports what a real run would do', async () => {
		seedEverything();

		const dry = await run({ dryRun: true });

		expect(dry.problems).toEqual([]);
		expect(dry.rolledBack).toBe(true);
		expect(
			['task_groups', 'tasks', 'task_proofs', 'task_events', 'task_comments'].map(countOf)
		).toEqual([0, 0, 0, 0, 0]);
		expect(bucket.objects.size).toBe(0);
		expect(formatReport(dry)).toContain('DRY RUN');
		expect(
			dry.tasks.flatMap((t) => t.proofs.flatMap((p) => p.images.map((i) => i.status)))
		).toEqual(['would copy']);
		expect(dry.images).toEqual({ copied: 0, wouldCopy: 1, present: 0, leftBehind: 0 });

		const real = await run();
		expect(real.rows).toEqual(dry.rows);
		expect(real.counts).toEqual(dry.counts);
	});

	it('prints no control characters from Puckstack text', async () => {
		ps.task({ id: 'ESC', creator: 'p-ana', title: 'Plant \u001b]52;c;cGF5\u0007trees' });

		const text = formatReport(await run());

		expect(text).toContain('"Plant \uFFFD]52;c;cGF5\uFFFDtrees"');
		// eslint-disable-next-line no-control-regex
		expect(text).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
	});

	it('keeps what Offcoin paid on the last approval, and only for that person and task', async () => {
		seedEverything();
		ps.history('A', 'approved', 'p-ana', T0 + 5 * DAY, {}, 'hA4');
		const pay = target.client.prepare(
			`INSERT INTO ledger_entries (id, user_id, eco, xp, kind, source_type, source_id, reason, created_at)
			 VALUES (?, ?, ?, 0, ?, 'offcoin_token_tx', ?, ?, ?)`
		);
		pay.run('l1', ben.id, 113, 'import', 'tx1', 'Task completed: A', T0);
		pay.run('l2', ben.id, 7, 'import', 'tx2', 'Task completed: B', T0);
		pay.run('l3', ana.id, 50, 'import', 'tx3', 'Task completed: A', T0);
		pay.run('l4', ben.id, 900, 'grant', 'tx4', 'Task completed: A', T0);

		const report = await run();

		expect(report.problems).toEqual([]);
		const paid = all("SELECT id, metadata FROM task_events WHERE task_id = 'A'").flatMap((e) => {
			const meta = JSON.parse(e.metadata as string);
			return 'paidEco' in meta ? [[e.id, meta.paidEco]] : [];
		});
		expect(paid).toEqual([['hA4', 113]]);
		const text = formatReport(report);
		expect(text).toContain('approved → done, easy 100 ECO, paid 113 ECO');
		expect(text).toContain('Finished tasks with their payment in the ledger: 1 of 1');
	});

	it('says so when a finished task has no payment in the ledger', async () => {
		seedEverything();

		const text = formatReport(await run());

		expect(text).toContain('approved → done, easy 100 ECO, NO PAYMENT FOUND in the ledger');
		expect(text).toContain('Finished tasks with their payment in the ledger: 0 of 1');
		expect(all("SELECT 1 FROM task_events WHERE metadata LIKE '%paidEco%'")).toEqual([]);
	});

	it('lists every task, group, proof, image, comment and event in the report', async () => {
		seedEverything();

		const text = formatReport(await run());

		for (const id of [
			'A',
			'B',
			'Q',
			'hA1',
			'hA2',
			'hA3',
			'imported-A',
			'imported-B',
			'cA1',
			'qc1'
		]) {
			expect(text).toContain(id);
		}
		expect(text).toContain('approved → done, easy 100 ECO');
		expect(text).toContain('image copied: proof/ws-eco/A/a-proof.webp → tasks/A/');
		expect(text).toContain('Verification passed.');
		expect(text).not.toMatch(/@/);
	});
});
