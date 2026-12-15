/** The admin transactions list on real rows: filters, paging, links, imported rows. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, seedTask, seedUser } from '$lib/server/test/fixture';
import * as schema from '$lib/server/db/schema';
import type { TransactionFilter } from '$lib/transactions';

const { db, client } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const { PAGE_SIZE, allTransactions, listTransactions, membersWithTransactions, parseFilter } =
	await import('./queries');

const none: TransactionFilter = { member: null, type: null, from: null, to: null };
const at = (iso: string) => new Date(iso);
const NOON = at('2026-12-10T12:00:00Z');

type Entry = typeof schema.ledgerEntries.$inferInsert;
let n = 0;
function entry(over: Partial<Entry> = {}): string {
	const id = over.id ?? `l${String(++n).padStart(4, '0')}`;
	db.insert(schema.ledgerEntries)
		.values({
			id,
			userId: 'ana',
			eco: 10,
			kind: 'task_reward',
			sourceType: 'task_event',
			sourceId: id,
			reason: 'Something',
			createdAt: NOON,
			...over
		})
		.run();
	return id;
}
const importedEco = (over: Partial<Entry> = {}) =>
	entry({ kind: 'import', sourceType: 'offcoin_token_tx', ...over });
const importedXp = (xp: number, over: Partial<Entry> = {}) =>
	entry({ kind: 'import', sourceType: 'offcoin_xp_tx', eco: 0, xp, reason: 'API: addXp', ...over });

/** The line for one ledger row, however the list is filtered. */
function line(id: string, filter = none) {
	const found = allTransactions(filter).find((t) => t.id === id);
	if (!found) throw new Error(`no line ${id}`);
	return found;
}

beforeEach(async () => {
	client.exec(
		'DELETE FROM ledger_entries; DELETE FROM thanks; DELETE FROM reward_grants; DELETE FROM tasks; DELETE FROM task_groups; DELETE FROM user;'
	);
	await seedUser(db, { id: 'ana', name: 'Ana', onboardingCompletedAt: NOON });
	await seedUser(db, {
		id: 'ben',
		name: 'Benjamin',
		displayName: 'Ben',
		onboardingCompletedAt: NOON
	});
	await seedUser(db, { id: 'rita', name: 'Rita', onboardingCompletedAt: NOON });
});

describe('the list', () => {
	it('is newest first, with who caused it', () => {
		const old = entry({ createdAt: at('2026-12-01T00:00:00Z') });
		const recent = entry({ eco: -5, xp: 7, actorId: 'ben' });
		const { rows } = listTransactions(none, null);
		expect(rows.map((r) => r.id)).toEqual([recent, old]);
		expect(rows[0]).toMatchObject({
			at: '2026-12-10T12:00:00.000Z',
			member: { id: 'ana', name: 'Ana', hasProfile: true },
			eco: -5,
			xp: 7,
			actor: 'Ben'
		});
		expect(rows[1].actor).toBeNull();
	});

	it('shows every row once when they all share a second', () => {
		const ids = Array.from({ length: 120 }, (_, i) => entry({ userId: i % 2 ? 'ana' : 'ben' }));
		const seen = [1, 2, 3].flatMap((p) => listTransactions(none, String(p)).rows.map((r) => r.id));
		expect(seen).toHaveLength(120);
		expect(new Set(seen)).toEqual(new Set(ids));
		expect(allTransactions(none).map((r) => r.id)).toEqual(seen);
	});

	it.each([
		['99', 3],
		['3', 3],
		['0', 1],
		['-1', 1],
		['2.5', 1],
		['x', 1],
		[null, 1]
	])('page %j shows page %i', (asked, shown) => {
		for (let i = 0; i < 2 * PAGE_SIZE + 1; i++) entry();
		const result = listTransactions(none, asked);
		expect([result.page, result.pages]).toEqual([shown, 3]);
		expect(result.rows).toHaveLength(shown === 3 ? 1 : PAGE_SIZE);
	});

	it('is one empty page when there is nothing', () => {
		expect(listTransactions(none, '4')).toEqual({
			rows: [],
			totals: { count: 0, eco: 0, xp: 0 },
			page: 1,
			pages: 1
		});
	});

	it('says so when no reason was recorded', () => {
		expect(line(entry({ reason: null })).reason).toBe('No reason recorded');
		expect(line(importedEco({ reason: ' ' })).reason).toBe('No reason recorded');
	});

	it('does not link members without an open profile', async () => {
		await seedUser(db, { id: 'left', membershipStatus: 'exited', onboardingCompletedAt: NOON });
		expect(line(entry({ userId: 'left' })).member.hasProfile).toBe(false);
	});
});

describe('links to tasks', () => {
	it('finds the task behind an event, a boost, a thank-you and a task with steps', async () => {
		db.insert(schema.taskGroups).values({ id: 'g1', title: 'Garden', createdAt: NOON }).run();
		await seedTask(db, { id: 'step2', creatorId: 'ana', groupId: 'g1', stepIndex: 1 });
		await seedTask(db, { id: 'step1', creatorId: 'ana', groupId: 'g1', stepIndex: 0 });
		await seedTask(db, { id: 'gate', creatorId: 'ana', title: 'Paint the gate' });
		db.insert(schema.taskEvents)
			.values({ id: 'ev', taskId: 'gate', action: 'approved', createdAt: NOON })
			.run();
		db.insert(schema.taskBoosts)
			.values({ id: 'bo', taskId: 'gate', userId: 'ana', eco: 25, createdAt: NOON })
			.run();
		const note = { fromUserId: 'ana', toUserId: 'ben', note: 'Secret note', createdAt: NOON };
		db.insert(schema.thanks)
			.values([
				{ id: 'th1', taskId: 'gate', ...note },
				{ id: 'th2', ...note }
			])
			.run();

		const paid = entry({ sourceId: 'ev', reason: 'Paint the gate' });
		expect(line(paid)).toMatchObject({ reason: 'Paint the gate', taskId: 'gate' });
		expect(line(entry({ kind: 'boost', sourceType: 'task_boost', sourceId: 'bo' })).taskId).toBe(
			'gate'
		);
		expect(
			line(entry({ kind: 'group_bonus', sourceType: 'task_group', sourceId: 'g1' })).taskId
		).toBe('step1');
		const thanked = entry({ kind: 'thanks', sourceType: 'thanks', sourceId: 'th1' });
		expect(line(thanked).taskId).toBe('gate');
		expect(
			line(entry({ kind: 'thanks', sourceType: 'thanks', sourceId: 'th2' })).taskId
		).toBeNull();
		expect(JSON.stringify(allTransactions(none))).not.toContain('Secret note');

		client.exec("DELETE FROM tasks WHERE id = 'gate'");
		expect(line(paid)).toMatchObject({ reason: 'Paint the gate', taskId: null });
	});
});

describe('filters', () => {
	const parse = (query: string) => parseFilter(new URLSearchParams(query));
	const ids = (filter: TransactionFilter) => allTransactions(filter).map((r) => r.id);

	it('reads member, type and days, and drops what it cannot use', () => {
		entry();
		expect(parse('member=ana&type=thanks&from=2026-12-01&to=2026-12-14')).toEqual({
			member: 'ana',
			type: 'thanks',
			from: '2026-12-01',
			to: '2026-12-14'
		});
		// Ben exists but has no transactions, so the filter could not show him.
		for (const query of [
			'',
			'member=&type=&from=&to=',
			'member=nobody&type=nonsense&from=2026-02-30&to=yesterday',
			'member=ben&type=toString&from=2026-13-01&to=20261214'
		])
			expect(parse(query)).toEqual(none);
	});

	it('combines member, type and both days', () => {
		const first = entry({ createdAt: at('2026-12-13T00:00:00Z') });
		const last = entry({ createdAt: at('2026-12-14T23:59:59Z') });
		entry({ createdAt: at('2026-12-12T23:59:59Z') });
		entry({ createdAt: at('2026-12-15T00:00:00Z') });
		entry({ createdAt: at('2026-12-14T10:00:00Z'), userId: 'ben' });
		entry({ createdAt: at('2026-12-14T10:00:00Z'), kind: 'grant' });
		expect(
			ids({ member: 'ana', type: 'task_reward', from: '2026-12-13', to: '2026-12-14' })
		).toEqual([last, first]);
	});

	it('adds up the whole filter, not the page', () => {
		for (let i = 0; i < 120; i++) entry({ eco: 10, xp: 1 });
		entry({ userId: 'ben', eco: -500 });
		const result = listTransactions({ ...none, member: 'ana' }, '2');
		expect(result.rows).toHaveLength(PAGE_SIZE);
		expect(result.totals).toEqual({ count: 120, eco: 1200, xp: 120 });
		expect(listTransactions(none, null).totals.eco).toBe(700);
	});

	it('offers only members with transactions, by name, telling equal names apart', async () => {
		await seedUser(db, { id: 'ana2', name: 'Ana', email: 'other-ana@example.com' });
		for (const userId of ['ben', 'ana', 'ana2']) entry({ userId });
		const [a, b, c] = membersWithTransactions();
		expect([a.name, b.name]).toContain('Ana (other-ana@example.com)');
		expect(c).toEqual({ id: 'ben', name: 'Ben' });
	});
});

describe('imported rows', () => {
	it('show the task title for a Puckstack id, or the stored text', async () => {
		await seedTask(db, {
			id: 'gate',
			creatorId: 'ana',
			title: 'Paint the gate',
			legacyPuckstackId: 'abc'
		});
		expect(line(importedEco({ reason: 'Task completed: abc' }))).toMatchObject({
			reason: 'Task completed: Paint the gate',
			taskId: 'gate'
		});
		expect(line(importedEco({ eco: -5, reason: 'Released task: abc' })).reason).toBe(
			'Released task: Paint the gate'
		);
		expect(line(importedEco({ reason: 'Released task: xyz' }))).toMatchObject({
			reason: 'Released task: xyz',
			taskId: null
		});
		const grant = entry({
			kind: 'grant',
			sourceType: 'reward_grant',
			reason: 'Task completed: abc'
		});
		expect(line(grant)).toMatchObject({ reason: 'Task completed: abc', taskId: null });
	});

	it('explain XP without a reason by its payment, two in one second included', async () => {
		await seedTask(db, { id: 'a', creatorId: 'ana', title: 'Gate', legacyPuckstackId: 'pa' });
		await seedTask(db, { id: 'b', creatorId: 'ana', title: 'Fence', legacyPuckstackId: 'pb' });
		importedEco({ eco: 100, reason: 'Task completed: pa' });
		importedEco({ eco: 50, reason: 'Task completed: pb' });
		const big = importedXp(150);
		const small = importedXp(75);
		const lonely = importedXp(999);
		expect(line(big)).toMatchObject({ reason: 'Task completed: Gate', taskId: 'a' });
		expect(line(small)).toMatchObject({ reason: 'Task completed: Fence', taskId: 'b' });
		expect(line(lonely)).toMatchObject({ reason: 'Imported XP', taskId: null });
	});

	it('do not guess between equal payments', () => {
		importedEco({ eco: 100, reason: 'Task completed: pa' });
		importedEco({ eco: 100, reason: 'Task completed: pb' });
		expect(line(importedXp(150)).reason).toBe('Imported XP');
	});

	it('find the payment, and a second claim on it, outside the filter', () => {
		const later = { ...none, from: '2026-12-11' };
		importedEco({
			eco: 100,
			reason: 'Task completed: gone',
			createdAt: at('2026-12-10T23:59:59Z')
		});
		const x = importedXp(150, { createdAt: at('2026-12-11T00:00:01Z') });
		expect(line(x, later).reason).toBe('Task completed: gone');
		importedXp(150, { createdAt: at('2026-12-10T23:59:57Z') });
		expect(line(x, later).reason).toBe('Imported XP');
	});

	it('name the steward of an old reward, and use its reason for XP without one', () => {
		db.insert(schema.rewardGrants)
			.values({
				recipientUserId: 'ana',
				actorUserId: 'rita',
				eco: 100,
				xp: 150,
				reason: 'Ran the workshop',
				offcoinEcoTxId: 'e1',
				offcoinXpTxId: 'x1',
				createdAt: NOON
			})
			.run();
		expect(line(importedEco({ sourceId: 'e1', reason: 'Ran the workshop' })).actor).toBe('Rita');
		expect(line(importedXp(150, { sourceId: 'x1' }))).toMatchObject({
			reason: 'Ran the workshop',
			actor: 'Rita'
		});
		// The same id on the other side is another transaction.
		expect(line(importedXp(150, { sourceId: 'e1' })).actor).toBeNull();
		expect(line(importedEco({ sourceId: 'e2', reason: 'Task completed: q' })).actor).toBeNull();
	});
});

describe('reading', () => {
	it('changes no row', () => {
		importedEco({ eco: 100, reason: 'Task completed: pa' });
		importedXp(150);
		const stored = () => client.prepare('SELECT * FROM ledger_entries ORDER BY id').all();
		const before = stored();
		listTransactions(none, null);
		allTransactions(none);
		expect(stored()).toEqual(before);
	});

	it('takes as many queries for 50 rows as for 5', () => {
		const queries = () => {
			const spy = vi.spyOn(client, 'prepare');
			listTransactions(none, null);
			const calls = spy.mock.calls.length;
			spy.mockRestore();
			return calls;
		};
		const add = (times: number) => {
			for (let i = 0; i < times; i++) {
				entry({ actorId: 'ben' });
				importedEco({ eco: 100 + 2 * i, reason: `Task completed: p${n}` });
				importedXp(150 + 3 * i);
				entry({ kind: 'boost', sourceType: 'task_boost' });
				entry({ kind: 'thanks', sourceType: 'thanks' });
			}
		};
		add(1);
		const few = queries();
		add(9);
		expect(listTransactions(none, null).rows).toHaveLength(50);
		expect(few).toBeGreaterThan(5);
		expect(queries()).toBe(few);
	});

	it('describes more rows than fit in one batch', () => {
		for (let i = 0; i < 1201; i++) entry();
		expect(new Set(allTransactions(none).map((r) => r.id)).size).toBe(1201);
	});
});
