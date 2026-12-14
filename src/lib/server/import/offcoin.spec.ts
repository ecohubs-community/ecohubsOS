/**
 * The Offcoin importer against a small Offcoin database and the real target
 * schema (the shared fixture).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { createTestDb, seedUser } from '../test/fixture';
import { importOffcoin, formatReport, type ImportOptions } from './offcoin';

const WS = 'ws-ours';
const T = 1_766_750_000; // unix seconds, like Offcoin's created_at

const OFFCOIN_DDL = `
CREATE TABLE tenants (id TEXT PRIMARY KEY, slug TEXT NOT NULL, linked_to_tenant_id TEXT, link_balance_mode TEXT);
CREATE TABLE members (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, token_balance INTEGER NOT NULL DEFAULT 0);
CREATE TABLE member_aliases (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, alias TEXT NOT NULL);
CREATE TABLE token_transactions (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, member_id TEXT NOT NULL,
  amount INTEGER NOT NULL, balance_after INTEGER NOT NULL, reason TEXT, created_at INTEGER NOT NULL, source_tenant_id TEXT);
CREATE TABLE xp_transactions (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, member_id TEXT NOT NULL,
  amount INTEGER NOT NULL, xp_after INTEGER NOT NULL, reason TEXT, created_at INTEGER NOT NULL, source_tenant_id TEXT);
CREATE TABLE member_balances (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, tenant_id TEXT NOT NULL,
  token_balance INTEGER NOT NULL DEFAULT 0, xp INTEGER NOT NULL DEFAULT 0);
CREATE TABLE achievements (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE member_achievements (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, achievement_id TEXT NOT NULL, unlocked_at INTEGER NOT NULL);
CREATE TABLE permissions (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE member_permissions (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, permission_id TEXT NOT NULL, granted_at INTEGER NOT NULL);
`;

let offcoin: Database.Database;
let target: ReturnType<typeof createTestDb>;
let seq = 0;

function member(
	id: string,
	aliases: string[],
	tx: { eco?: number[]; xp?: number[] },
	balance?: { eco: number; xp: number }
) {
	const eco = tx.eco ?? [];
	const xp = tx.xp ?? [];
	const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);
	offcoin
		.prepare('INSERT INTO members (id, tenant_id, name, xp, token_balance) VALUES (?, ?, ?, ?, ?)')
		.run(id, 't-eco', `Name ${id}`, balance?.xp ?? sum(xp), balance?.eco ?? sum(eco));
	for (const a of aliases)
		offcoin.prepare('INSERT INTO member_aliases VALUES (?, ?, ?)').run(`a${++seq}`, id, a);
	for (const amount of eco) {
		offcoin
			.prepare('INSERT INTO token_transactions VALUES (?, ?, ?, ?, 0, ?, ?, NULL)')
			.run(`tok${++seq}`, 't-eco', id, amount, 'Task reward', T + seq);
	}
	for (const amount of xp) {
		offcoin
			.prepare('INSERT INTO xp_transactions VALUES (?, ?, ?, ?, 0, ?, ?, NULL)')
			.run(`xp${++seq}`, 't-eco', id, amount, 'Task reward', T + seq);
	}
}

function run(over: Partial<ImportOptions> = {}) {
	return importOffcoin({
		offcoin,
		target: target.client,
		tenantSlug: 'ecohubs',
		workspaceId: WS,
		dryRun: false,
		now: T + 1000,
		...over
	});
}

function balance(userId: string) {
	return target.client.prepare('SELECT eco, xp FROM user WHERE id = ?').get(userId);
}

function ledgerCount(): number {
	return (target.client.prepare('SELECT count(*) AS n FROM ledger_entries').get() as { n: number })
		.n;
}

beforeEach(() => {
	offcoin = new Database(':memory:');
	offcoin.exec(OFFCOIN_DDL);
	offcoin.prepare("INSERT INTO tenants VALUES ('t-eco', 'ecohubs', NULL, NULL)").run();
	target = createTestDb();
});

describe('importOffcoin', () => {
	it('turns each transaction into one import row with its amount, reason and date', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		member('m1', [`puckstack:${WS}:P1`], { eco: [30, -10], xp: [45] });

		const report = run();

		expect(report.problems).toEqual([]);
		expect(report.rows).toEqual({ inserted: 3, alreadyPresent: 0 });
		expect(balance(ana.id)).toEqual({ eco: 20, xp: 45 });
		const rows = target.client
			.prepare(
				'SELECT eco, xp, kind, source_type, reason, created_at FROM ledger_entries ORDER BY created_at'
			)
			.all();
		expect(rows).toEqual([
			{
				eco: 30,
				xp: 0,
				kind: 'import',
				source_type: 'offcoin_token_tx',
				reason: 'Task reward',
				created_at: expect.any(Number)
			},
			{
				eco: -10,
				xp: 0,
				kind: 'import',
				source_type: 'offcoin_token_tx',
				reason: 'Task reward',
				created_at: expect.any(Number)
			},
			{
				eco: 0,
				xp: 45,
				kind: 'import',
				source_type: 'offcoin_xp_tx',
				reason: 'Task reward',
				created_at: expect.any(Number)
			}
		]);
		expect(report.matched).toMatchObject([
			{
				memberId: 'm1',
				userId: ana.id,
				via: 'puckstack_id',
				offcoin: { eco: 20, xp: 45 },
				ledger: { eco: 20, xp: 45 }
			}
		]);
	});

	it('a second run adds nothing and leaves balances alone', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		member('m1', ['puckstack:P1'], { eco: [30], xp: [45] }, { eco: 50, xp: 45 });

		run();
		const before = ledgerCount();
		const second = run();

		expect(second.problems).toEqual([]);
		expect(second.rows.inserted).toBe(0);
		expect(second.corrections).toEqual([]);
		expect(ledgerCount()).toBe(before);
		expect(balance(ana.id)).toEqual({ eco: 50, xp: 45 });
	});

	it('writes one correction when the sums disagree with the balance', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		member('m1', ['puckstack:P1'], { eco: [40], xp: [10] }, { eco: 50, xp: 10 });

		const report = run();

		expect(report.corrections).toEqual([{ memberId: 'm1', userId: ana.id, eco: 10, xp: 0 }]);
		const correction = target.client
			.prepare(
				"SELECT eco, xp, source_type, source_id, reason FROM ledger_entries WHERE kind = 'adjustment'"
			)
			.get();
		expect(correction).toEqual({
			eco: 10,
			xp: 0,
			source_type: 'offcoin_member',
			source_id: 'm1',
			reason: 'Offcoin balance correction'
		});
		expect(balance(ana.id)).toEqual({ eco: 50, xp: 10 });
	});

	it('fails verification when Offcoin moved again after a correction', async () => {
		await seedUser(target.db, { puckstackUserId: 'P1' });
		member('m1', ['puckstack:P1'], { eco: [40] }, { eco: 50, xp: 0 });
		run();
		offcoin.prepare("UPDATE members SET token_balance = 55 WHERE id = 'm1'").run();

		const report = run();

		expect(report.problems).toEqual([expect.stringContaining('already has a correction')]);
	});

	it('imports an exited member and brings them back to zero', async () => {
		const gone = await seedUser(target.db, { puckstackUserId: 'P1', membershipStatus: 'exited' });
		member('m1', ['puckstack:P1'], { eco: [25], xp: [30] });

		const report = run();

		expect(report.problems).toEqual([]);
		expect(report.exitedZeroed).toEqual([
			{ userId: gone.id, email: gone.email, eco: -25, xp: -30 }
		]);
		expect(balance(gone.id)).toEqual({ eco: 0, xp: 0 });
		const kinds = target.client
			.prepare('SELECT kind, source_type FROM ledger_entries WHERE user_id = ? ORDER BY kind')
			.all(gone.id);
		expect(kinds).toEqual([
			{ kind: 'adjustment', source_type: 'offcoin_import_exited' },
			{ kind: 'import', source_type: 'offcoin_token_tx' },
			{ kind: 'import', source_type: 'offcoin_xp_tx' }
		]);
		// And a second run neither re-zeroes nor complains.
		expect(run()).toMatchObject({ problems: [], exitedZeroed: [] });
	});

	it('reports an unmatched member with points as needing a manual match', () => {
		member('m1', ['puckstack:OTHER:P7'], { xp: [30] });
		member('m2', [], {});

		const report = run();

		expect(report.problems).toEqual([]);
		expect(report.unmatched).toEqual([
			{
				memberId: 'm1',
				name: 'Name m1',
				puckstackUserId: null,
				reason: "Only another workspace's Puckstack alias",
				offcoin: { eco: 0, xp: 30 },
				hasPoints: true
			},
			{
				memberId: 'm2',
				name: 'Name m2',
				puckstackUserId: null,
				reason: 'No Puckstack alias',
				offcoin: { eco: 0, xp: 0 },
				hasPoints: false
			}
		]);
		expect(ledgerCount()).toBe(0);
		expect(formatReport(report)).toContain('NEEDS A MANUAL MATCH');
	});

	it('matches by Puckstack email when no user carries the id', async () => {
		const bo = await seedUser(target.db, { puckstackUserId: null, email: 'bo@example.com' });
		member('m1', ['puckstack:P2'], { eco: [5] });
		const puckstack = new Database(':memory:');
		puckstack.exec(
			"CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT); INSERT INTO users VALUES ('P2', 'Bo@Example.com');"
		);

		const report = run({ puckstack });

		expect(report.matched).toMatchObject([{ userId: bo.id, via: 'email' }]);
		expect(balance(bo.id)).toEqual({ eco: 5, xp: 0 });
	});

	it('a dry run reports the real figures and writes nothing', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		member('m1', ['puckstack:P1'], { eco: [30], xp: [45] }, { eco: 40, xp: 45 });

		const report = run({ dryRun: true });

		expect(report.dryRun).toBe(true);
		expect(report.rows.inserted).toBe(2 + 1);
		expect(report.matched[0].ledger).toEqual({ eco: 40, xp: 45 });
		expect(ledgerCount()).toBe(0);
		expect(balance(ana.id)).toEqual({ eco: 0, xp: 0 });
		expect(target.client.inTransaction).toBe(false);
	});

	it('refuses two Offcoin members resolving to one user and rolls everything back', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		await seedUser(target.db, { puckstackUserId: 'P2' });
		member('m1', [`puckstack:${WS}:P1`], { eco: [10] });
		member('m2', ['puckstack:P1'], { eco: [20] });
		member('m3', ['puckstack:P2'], { eco: [5] });

		const report = run();

		expect(report.problems).toEqual([expect.stringContaining(`resolve to user ${ana.id}`)]);
		expect(report.matched.map((m) => m.memberId)).toEqual(['m3']);
		// A real run with problems commits nothing, not even the clean member.
		expect(ledgerCount()).toBe(0);
	});

	it('refuses independent-mode balances', async () => {
		offcoin.prepare("INSERT INTO tenants VALUES ('t-side', 'side', 't-eco', 'independent')").run();
		offcoin.prepare("INSERT INTO member_balances VALUES ('b1', 'mx', 't-side', 10, 0)").run();

		const report = run();

		expect(report.problems).toEqual([expect.stringContaining('independent-mode')]);
		expect(report.linkedTenants).toEqual([
			{ slug: 'side', mode: 'independent', members: 0, membersWithPoints: 0 }
		]);
	});

	it('lists grant and video transaction ids that have no imported row', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		const actor = await seedUser(target.db);
		member('m1', ['puckstack:P1'], { eco: [10] });
		const tokId = (offcoin.prepare('SELECT id FROM token_transactions').get() as { id: string }).id;
		target.client
			.prepare(
				"INSERT INTO reward_grants (id, recipient_user_id, actor_user_id, eco, xp, reason, offcoin_eco_tx_id, offcoin_xp_tx_id, created_at) VALUES ('g1', ?, ?, 10, 15, 'r', ?, 'xp-missing', 0)"
			)
			.run(ana.id, actor.id, tokId);

		const report = run();

		expect(report.missingTxLinks).toEqual([
			{ table: 'reward_grants', rowId: 'g1', txId: 'xp-missing' }
		]);
	});

	it('exports achievements and permissions held, with the matched user', async () => {
		const ana = await seedUser(target.db, { puckstackUserId: 'P1' });
		member('m1', ['puckstack:P1'], {});
		offcoin.exec(`
			INSERT INTO achievements VALUES ('ach1', 't-eco', 'first-task', 'First task');
			INSERT INTO member_achievements VALUES ('ma1', 'm1', 'ach1', ${T});
			INSERT INTO permissions VALUES ('p1', 't-eco', 'vote', 'Vote');
			INSERT INTO member_permissions VALUES ('mp1', 'm1', 'p1', ${T});
		`);

		const { exports } = run();

		expect(exports.achievements).toEqual([
			{
				memberId: 'm1',
				userId: ana.id,
				email: ana.email,
				key: 'first-task',
				name: 'First task',
				at: T
			}
		]);
		expect(exports.permissions).toEqual([
			{ memberId: 'm1', userId: ana.id, email: ana.email, key: 'vote', name: 'Vote', at: T }
		]);
	});

	it('throws on an unknown tenant', () => {
		expect(() => run({ tenantSlug: 'nope' })).toThrow('No Offcoin tenant with slug "nope"');
	});
});
