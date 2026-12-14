/**
 * grantReward against a real database.
 *
 * The pure maths lives in rewards.spec.ts. What needs a database is the grant
 * row and its ledger credit — which must land together or not at all, since
 * the grant row is both the record of who gave what and the input to the
 * actor's daily cap.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser, withFailingInserts } from './test/fixture';
import { and, eq } from 'drizzle-orm';
import * as schema from './db/schema';
import { POLICY } from '$lib/policy';

const { db, client } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const promotion = vi.hoisted(() => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' as const }))
}));
vi.mock('$lib/server/promotion', () => promotion);

const discord = vi.hoisted(() => ({ sendDiscordMessage: vi.fn(async () => true) }));
vi.mock('$lib/server/discord', () => discord);

const { grantReward, xpGrantedToday } = await import('./rewards');

const REASON = 'Ran the community call all quarter';

beforeEach(() => {
	vi.clearAllMocks();
	discord.sendDiscordMessage.mockResolvedValue(true);
});

/** Grants written by one actor — the fixture database is shared across tests. */
function grantsBy(actorUserId: string) {
	return db
		.select()
		.from(schema.rewardGrants)
		.where(eq(schema.rewardGrants.actorUserId, actorUserId))
		.all();
}

function ledgerFor(userId: string) {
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

async function pair(recipientOver: Partial<typeof schema.user.$inferInsert> = {}) {
	const actor = await seedUser(db);
	const recipient = await seedUser(db, recipientOver);
	return { actor, recipient };
}

describe('a grant that completes', () => {
	it('writes the grant row and a ledger credit pointing at it', async () => {
		const { actor, recipient } = await pair();

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});

		expect(result).toMatchObject({ ok: true, eco: 10, xp: 15, announced: true });
		const [grant] = grantsBy(actor.id);
		expect(grant).toMatchObject({ eco: 10, xp: 15 });
		expect(ledgerFor(recipient.id)).toEqual([
			expect.objectContaining({
				eco: 10,
				xp: 15,
				kind: 'grant',
				sourceType: 'reward_grant',
				sourceId: grant.id,
				actorId: actor.id,
				reason: REASON
			})
		]);
		expect(totals(recipient.id)).toEqual({ eco: 10, xp: 15 });
	});

	it('still lands when Discord is down, and says the post did not go out', async () => {
		const { actor, recipient } = await pair();
		discord.sendDiscordMessage.mockResolvedValue(false);

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});

		expect(result).toMatchObject({ ok: true, announced: false });
		expect(grantsBy(actor.id)[0].announcedAt).toBeNull();
		expect(totals(recipient.id)).toEqual({ eco: 10, xp: 15 });
	});

	it('pays a member who never had a Puckstack id', async () => {
		const { actor, recipient } = await pair({ puckstackUserId: null });

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 20,
			reason: REASON
		});

		expect(result.ok).toBe(true);
		expect(totals(recipient.id)).toEqual({ eco: 20, xp: 30 });
	});

	it('reports a level-up from the ledger and starts promotion', async () => {
		const { actor, recipient } = await pair({ xp: 90 });

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});

		expect(result).toMatchObject({ ok: true, levelledUp: true, newLevel: 1 });
		expect(promotion.promoteIfEligible).toHaveBeenCalledWith(recipient.id);
		expect(discord.sendDiscordMessage).toHaveBeenCalledWith({
			content: expect.stringContaining('**Level 1**')
		});
	});

	it('counts toward the actor daily cap', async () => {
		const { actor, recipient } = await pair();
		await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});

		expect(await xpGrantedToday(actor.id)).toBe(15);
	});
});

describe('the daily cap', () => {
	it('refuses a grant that would pass it, writing nothing', async () => {
		const { actor, recipient } = await pair();
		const cap = POLICY.grants.maxXpPerActorPerDay;
		// Fill the actor's day to 15 XP short of the cap.
		await db.insert(schema.rewardGrants).values({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 0,
			xp: cap - 15,
			reason: 'earlier today'
		});

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 20,
			reason: REASON
		});

		expect(result).toEqual({
			ok: false,
			error: 'That would pass your daily limit — 15 XP left today'
		});
		expect(ledgerFor(recipient.id)).toHaveLength(0);
	});

	it('lets only one of two grants sent at once through when both would pass it', async () => {
		const { actor, recipient } = await pair();
		const cap = POLICY.grants.maxXpPerActorPerDay;
		await db.insert(schema.rewardGrants).values({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 0,
			xp: cap - 60,
			reason: 'earlier today'
		});

		const results = await Promise.all([
			grantReward({
				recipientUserId: recipient.id,
				actorUserId: actor.id,
				eco: 26,
				reason: REASON
			}),
			grantReward({ recipientUserId: recipient.id, actorUserId: actor.id, eco: 26, reason: REASON })
		]);

		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(ledgerFor(recipient.id)).toHaveLength(1);
		expect(await xpGrantedToday(actor.id)).toBe(cap - 60 + 39);
	});
});

describe('a grant that fails to save', () => {
	it('leaves neither the grant row nor the credit behind', async () => {
		const { actor, recipient } = await pair();

		let result;
		await withFailingInserts(client, 'ledger_entries', async () => {
			result = await grantReward({
				recipientUserId: recipient.id,
				actorUserId: actor.id,
				eco: 10,
				reason: REASON
			});
		});

		expect(result).toMatchObject({ ok: false });
		expect(grantsBy(actor.id)).toHaveLength(0);
		expect(totals(recipient.id)).toEqual({ eco: 0, xp: 0 });
		expect(discord.sendDiscordMessage).not.toHaveBeenCalled();
	});
});

describe('who may receive', () => {
	it('refuses a member who has left', async () => {
		const { actor, recipient } = await pair({ membershipStatus: 'exited' });

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});

		expect(result.ok).toBe(false);
		expect(ledgerFor(recipient.id)).toHaveLength(0);
	});

	it('refuses a member whose exit landed after the first read', async () => {
		const { actor, recipient } = await pair({ membershipStatus: 'exited' });
		// The pre-transaction read still sees them as active, as it would if the
		// exit committed in between.
		const findFirst = db.query.user.findFirst.bind(db.query.user);
		const spy = vi.spyOn(db.query.user, 'findFirst').mockImplementation((async (
			args: Parameters<typeof findFirst>[0]
		) => {
			const row = await findFirst(args);
			return row?.id === recipient.id ? { ...row, membershipStatus: 'active' } : row;
		}) as typeof findFirst);

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});
		spy.mockRestore();

		expect(result).toEqual({ ok: false, error: 'This member has left the community' });
		expect(grantsBy(actor.id)).toHaveLength(0);
		expect(ledgerFor(recipient.id)).toHaveLength(0);
	});

	it('refuses NaN, the one amount every other check lets through', async () => {
		// NaN <= 0, NaN > max and the daily-cap comparison are all false, so
		// without an explicit guard it would reach the ledger.
		const { actor, recipient } = await pair();

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: Number.NaN,
			reason: REASON
		});

		expect(result.ok).toBe(false);
		expect(grantsBy(actor.id)).toHaveLength(0);
	});

	it('refuses an infinite amount via the per-grant ceiling', async () => {
		// Reachable, unlike NaN: JSON.parse turns 1e400 into Infinity, which
		// passes the route's typeof check.
		const { actor, recipient } = await pair();

		const result = await grantReward({
			recipientUserId: recipient.id,
			actorUserId: actor.id,
			eco: Number.POSITIVE_INFINITY,
			reason: REASON
		});

		expect(result.error).toContain('cannot exceed');
	});

	it('refuses a self-grant', async () => {
		const actor = await seedUser(db);

		const result = await grantReward({
			recipientUserId: actor.id,
			actorUserId: actor.id,
			eco: 10,
			reason: REASON
		});

		expect(result.ok).toBe(false);
		expect(
			db
				.select()
				.from(schema.ledgerEntries)
				.where(and(eq(schema.ledgerEntries.userId, actor.id)))
				.all()
		).toHaveLength(0);
	});
});
