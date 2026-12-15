/**
 * Imported rows read back through the task board's own queries, the way the
 * pages read them: the import is only done if `/tasks` and `/tasks/[id]`
 * show it right.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, seedUser } from '../test/fixture';
import { createMemoryStorage } from '../test/memory-storage';
import { createPuckstackDb } from '../test/puckstack-fixture';
import { webpExtended } from '../test/image-fixtures';
import { ROLE_GROUPS } from '$lib/policy';
import { renderMarkdown } from '$lib/markdown';

let current = createTestDb();
vi.mock('$lib/server/db', () => ({
	get db() {
		return current.db;
	}
}));

const q = await import('$lib/server/tasks/queries');
const { importPuckstack, storageImageSource, targetImageName } = await import('./puckstack');

const T0 = 1_765_000_000;
const DAY = 86_400;
const MEMBER = JSON.stringify([ROLE_GROUPS.member]);

beforeEach(() => {
	current = createTestDb();
});

describe('imported tasks on the board', () => {
	it('shows a finished quest step, its proof photo, history and comments', async () => {
		const ana = await seedUser(current.db, { puckstackUserId: 'p-ana', groups: MEMBER, xp: 400 });
		const me = await seedUser(current.db, { groups: MEMBER, xp: 0 });
		const source = createMemoryStorage();
		const bucket = createMemoryStorage();
		const key = 'proof/ws-eco/S1/a-proof.webp';
		source.objects.set(key, { bytes: webpExtended(1280, 960), contentType: 'image/webp' });

		const ps = createPuckstackDb(T0)
			.user('p-ana', 'Ana', null)
			.user('p-gone', 'Gwen', null)
			.workspace('ws-eco', 'ecohubs', 'p-ana')
			.quest({ id: 'Q1', title: 'Garden', description: '<p>For the garden.</p>', bonus: 30 })
			.task({
				id: 'S1',
				creator: 'p-ana',
				assignee: 'p-gone',
				quest: 'Q1',
				sequence: 0,
				state: 'approved',
				title: 'Dig'
			})
			.task({
				id: 'S2',
				creator: 'p-ana',
				quest: 'Q1',
				sequence: 1,
				state: 'draft',
				title: 'Plant'
			})
			.dependency('Q1', 'S2', 'S1')
			.deadline('S1', T0 + 7 * DAY, 1.25, T0)
			.history('S1', 'created', 'p-ana', T0)
			.history('S1', 'taken', 'p-gone', T0 + DAY)
			.history('S1', 'proof_submitted', 'p-gone', T0 + 2 * DAY, {
				description: 'Dug the beds',
				links: ['https://photos.example/beds'],
				images: [`https://files.example/puckstack/${key}`]
			})
			.history('S1', 'approved', 'p-ana', T0 + 3 * DAY)
			.comment('S1', 'p-ana', 'Thanks &amp; well done', T0 + 4 * DAY);

		const report = await importPuckstack({
			puckstack: ps.db,
			target: current.client,
			workspaceSlug: 'ecohubs',
			images: { source: storageImageSource(source), target: bucket },
			dryRun: false,
			daysToFinish: 7,
			now: T0 + 30 * DAY
		});
		expect(report.problems).toEqual([]);

		const detail = q.taskDetail('S1', q.getViewer(me.id))!;
		expect(detail.state).toBe('done');
		expect(detail.descriptionMd).toBe('For the garden.\n\nDo the work described here.');
		expect(renderMarkdown(detail.descriptionMd)).toContain('<p>For the garden.</p>');
		expect(detail.assignee?.name).toBe('Gwen');
		expect(detail.group?.title).toBe('Garden');
		expect(detail.group?.steps.map((s) => [s.title, s.state, s.waitsFor.length])).toEqual([
			['Dig', 'done', 0],
			['Plant', 'open', 0]
		]);
		expect(detail.proofs).toEqual([
			expect.objectContaining({
				bodyMd: 'Dug the beds',
				links: ['https://photos.example/beds'],
				images: [targetImageName(key, 'webp')],
				onTime: true
			})
		]);
		expect(q.proofListsImage('S1', targetImageName(key, 'webp'))).toBe(true);
		expect(detail.comments.map((c) => [c.user?.id, c.bodyMd])).toEqual([
			[ana.id, 'Thanks & well done']
		]);
		expect(detail.history.map((h) => h.text)).toEqual([
			`${ana.name} posted it`,
			'Someone took it',
			'Someone sent in their work',
			`${ana.name} said it looks good`,
			'Moved over from Puckstack'
		]);

		// Gwen has no account, so no payment is on record; the page works it out.
		expect(detail.approval).toMatchObject({ paidEco: undefined });
		current.client
			.prepare(
				`UPDATE task_events SET metadata = json_set(metadata, '$.paidEco', 113)
				 WHERE task_id = 'S1' AND action = 'approved'`
			)
			.run();
		expect(q.taskDetail('S1', q.getViewer(me.id))!.approval?.paidEco).toBe(113);

		const list = q.listTasks(q.getViewer(me.id));
		expect(list.done.map((c) => c.id)).toEqual(['S1']);
		expect(
			list.forYou.flatMap((c) => ('steps' in c ? c.steps.map((s) => s.id) : [c.id]))
		).toContain('S2');
	});
});
