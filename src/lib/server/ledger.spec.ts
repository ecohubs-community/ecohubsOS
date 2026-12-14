/**
 * The ledger against the real schema: every assertion reads the rows and the
 * cached totals as written.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser } from './test/fixture';
import { eq } from 'drizzle-orm';
import * as schema from './db/schema';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const promotion = vi.hoisted(() => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' as const }))
}));
vi.mock('$lib/server/promotion', () => promotion);

const ledger = await import('./ledger');
const { credit, debit, spend, zeroBalances, balances, spendTx, InsufficientBalanceError } = ledger;

const src = (id: string) => ({ type: 'test_event', id });

function rowsFor(userId: string) {
	return db
		.select()
		.from(schema.ledgerEntries)
		.where(eq(schema.ledgerEntries.userId, userId))
		.all();
}
function totals(userId: string) {
	return db
		.select({ eco: schema.user.eco, xp: schema.user.xp })
		.from(schema.user)
		.where(eq(schema.user.id, userId))
		.get();
}

beforeEach(() => vi.clearAllMocks());

describe('credit', () => {
	it('writes one row and moves the cache with it', async () => {
		const u = await seedUser(db, { eco: 10, xp: 20 });

		const r = credit(u.id, { eco: 5, xp: 8, kind: 'grant', source: src('c1'), reason: 'Thanks' });

		expect(r.duplicate).toBe(false);
		expect(r.before).toEqual({ eco: 10, xp: 20 });
		expect(r.after).toEqual({ eco: 15, xp: 28 });
		expect(totals(u.id)).toEqual({ eco: 15, xp: 28 });
		const rows = rowsFor(u.id);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			eco: 5,
			xp: 8,
			kind: 'grant',
			sourceType: 'test_event',
			sourceId: 'c1',
			reason: 'Thanks'
		});
	});

	it('treats the same source as a duplicate and changes nothing', async () => {
		const u = await seedUser(db);

		const first = credit(u.id, { eco: 5, xp: 5, kind: 'grant', source: src('dup') });
		const second = credit(u.id, { eco: 5, xp: 5, kind: 'grant', source: src('dup') });

		expect(second.duplicate).toBe(true);
		expect(second.entry.id).toBe(first.entry.id);
		expect(second.promotion).toBeNull();
		expect(rowsFor(u.id)).toHaveLength(1);
		expect(totals(u.id)).toEqual({ eco: 5, xp: 5 });
	});

	it('lets the same source pay two different members', async () => {
		const a = await seedUser(db);
		const b = await seedUser(db);

		credit(a.id, { eco: 3, kind: 'group_bonus', source: src('shared') });
		credit(b.id, { eco: 4, kind: 'group_bonus', source: src('shared') });

		expect(totals(a.id)?.eco).toBe(3);
		expect(totals(b.id)?.eco).toBe(4);
	});

	it.each<[{ eco?: number; xp?: number }, string]>([
		[{ eco: -1 }, 'negative'],
		[{ eco: 1.5 }, 'fractional'],
		[{ eco: 0, xp: 0 }, 'zero and zero'],
		[{ eco: Number.NaN }, 'NaN']
	])('refuses %o (%s)', async (amounts) => {
		const u = await seedUser(db);
		expect(() => credit(u.id, { ...amounts, kind: 'grant', source: src('bad') })).toThrow(
			RangeError
		);
		expect(rowsFor(u.id)).toHaveLength(0);
	});

	it('throws for an unknown user and writes nothing', () => {
		expect(() => credit('nobody', { eco: 1, kind: 'grant', source: src('ghost') })).toThrow();
		expect(rowsFor('nobody')).toHaveLength(0);
	});

	it('starts promotion only when it added XP', async () => {
		const u = await seedUser(db);

		const withXp = credit(u.id, { eco: 1, xp: 1, kind: 'grant', source: src('p1') });
		await withXp.promotion;
		expect(promotion.promoteIfEligible).toHaveBeenCalledWith(u.id);

		promotion.promoteIfEligible.mockClear();
		const ecoOnly = credit(u.id, { eco: 1, kind: 'grant', source: src('p2') });
		expect(ecoOnly.promotion).toBeNull();
		expect(promotion.promoteIfEligible).not.toHaveBeenCalled();
	});
});

describe('debit', () => {
	it('never takes a balance below zero and records what it took', async () => {
		const u = await seedUser(db, { eco: 4, xp: 50 });

		const r = debit(u.id, { eco: 10, kind: 'task_penalty', source: src('pen') });

		expect(totals(u.id)).toEqual({ eco: 0, xp: 50 });
		expect(r.entry).toMatchObject({ eco: -4, xp: 0 });
	});

	it('records a zero row against an empty balance, so the event cannot apply twice', async () => {
		const u = await seedUser(db, { eco: 0 });

		debit(u.id, { eco: 10, kind: 'task_penalty', source: src('empty') });
		await db.update(schema.user).set({ eco: 30 }).where(eq(schema.user.id, u.id));
		const again = debit(u.id, { eco: 10, kind: 'task_penalty', source: src('empty') });

		expect(again.duplicate).toBe(true);
		expect(totals(u.id)?.eco).toBe(30);
		expect(rowsFor(u.id)).toEqual([expect.objectContaining({ eco: 0 })]);
	});
});

describe('spend', () => {
	it('takes ECO within the balance', async () => {
		const u = await seedUser(db, { eco: 50 });

		const r = spend(u.id, { eco: 30, kind: 'thanks', source: src('s1') });

		expect(totals(u.id)?.eco).toBe(20);
		expect(r.entry).toMatchObject({ eco: -30, xp: 0 });
	});

	it('refuses past the balance and rolls back the whole transaction', async () => {
		const u = await seedUser(db, { eco: 20 });
		const other = await seedUser(db);

		expect(() =>
			db.transaction((tx) => {
				// The caller's own row, which must vanish with the refused spend.
				ledger.creditTx(tx, other.id, { eco: 30, kind: 'boost_payout', source: src('pair') });
				spendTx(tx, u.id, { eco: 30, kind: 'boost', source: src('pair') });
			})
		).toThrow(InsufficientBalanceError);

		expect(totals(u.id)?.eco).toBe(20);
		expect(rowsFor(u.id)).toHaveLength(0);
		expect(rowsFor(other.id)).toHaveLength(0);
		expect(totals(other.id)?.eco).toBe(0);
	});

	it('lets only one of two spends through when together they exceed the balance', async () => {
		const u = await seedUser(db, { eco: 50 });

		spend(u.id, { eco: 30, kind: 'thanks', source: src('a') });
		expect(() => spend(u.id, { eco: 30, kind: 'thanks', source: src('b') })).toThrow(
			InsufficientBalanceError
		);

		expect(totals(u.id)?.eco).toBe(20);
		expect(rowsFor(u.id)).toHaveLength(1);
	});

	it('does not spend twice for the same source', async () => {
		const u = await seedUser(db, { eco: 50 });

		spend(u.id, { eco: 10, kind: 'thanks', source: src('once') });
		const again = spend(u.id, { eco: 10, kind: 'thanks', source: src('once') });

		expect(again.duplicate).toBe(true);
		expect(totals(u.id)?.eco).toBe(40);
	});
});

describe('zeroBalances', () => {
	it('brings ECO and XP to zero with one adjustment and keeps the history', async () => {
		const u = await seedUser(db);
		credit(u.id, { eco: 120, xp: 300, kind: 'grant', source: src('earned') });

		const r = zeroBalances(u.id, { source: { type: 'membership_event', id: 'exit-1' } });

		expect(totals(u.id)).toEqual({ eco: 0, xp: 0 });
		expect(r.entry).toMatchObject({ kind: 'adjustment', eco: -120, xp: -300 });
		expect(rowsFor(u.id)).toHaveLength(2);
	});
});

describe('balances', () => {
	it('returns totals, level and progress', async () => {
		const u = await seedUser(db, { eco: 40, xp: 150 });

		expect(balances(u.id)).toMatchObject({
			eco: 40,
			xp: 150,
			level: 1,
			progress: { nextLevelXp: 400 }
		});
	});

	it('returns null for an unknown user', () => {
		expect(balances('nobody')).toBeNull();
	});
});
