/**
 * The Wayfinder payout sweep against a real database.
 *
 * This is the one piece of Wayfinder that moves ECO and XP into existing
 * members' balances in bulk, so the properties that matter are: it pays the
 * right people once, a second run pays nobody, and a dry run moves nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser } from './test/fixture';
import { and, eq } from 'drizzle-orm';
import * as schema from './db/schema';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' }))
}));

const { backfillWayfinderRewards } = await import('./wayfinder-backfill');
const { WELCOME_VIDEO_ID, findWayfinderVideo } = await import('$lib/wayfinder/videos');

const WELCOME_ECO = findWayfinderVideo(WELCOME_VIDEO_ID)!.rewardEco;
const WELCOME_XP = Math.round(WELCOME_ECO * 1.5);
const VOTING_ECO = findWayfinderVideo('voting')!.rewardEco;

const WATCHED_AT = new Date('2026-03-01T09:00:00.000Z');

beforeEach(async () => {
	vi.clearAllMocks();
	// These assert on run totals, so each needs the whole population to itself.
	// Deleting the users cascades to their watch and ledger rows.
	await db.delete(schema.ledgerEntries);
	await db.delete(schema.wayfinderWatches);
	await db.delete(schema.user);
});

function watchRow(userId: string, videoId = WELCOME_VIDEO_ID) {
	return db
		.select()
		.from(schema.wayfinderWatches)
		.where(
			and(eq(schema.wayfinderWatches.userId, userId), eq(schema.wayfinderWatches.videoId, videoId))
		)
		.get();
}

function totals(userId: string) {
	return db
		.select({ eco: schema.user.eco, xp: schema.user.xp })
		.from(schema.user)
		.where(eq(schema.user.id, userId))
		.get();
}

async function watch(userId: string, videoId: string, over: Record<string, unknown> = {}) {
	await db
		.insert(schema.wayfinderWatches)
		.values({ userId, videoId, watchedAt: WATCHED_AT, ...over });
}

describe('a dry run', () => {
	it('reports who would be paid without writing anything', async () => {
		const member = await seedUser(db, { introWatchedAt: WATCHED_AT });

		const result = await backfillWayfinderRewards('admin', true);

		expect(result).toMatchObject({
			welcomeRowsCreated: 1,
			rewarded: 1,
			totalEco: WELCOME_ECO,
			totalXp: WELCOME_XP
		});
		expect(result.recipients).toContainEqual(
			expect.objectContaining({ userId: member.id, videoId: WELCOME_VIDEO_ID, eco: WELCOME_ECO })
		);
		expect(watchRow(member.id)).toBeUndefined();
		expect(totals(member.id)).toEqual({ eco: 0, xp: 0 });
	});
});

describe('a real run', () => {
	it('pays the welcome video and dates the watch to when they actually watched', async () => {
		const member = await seedUser(db, { introWatchedAt: WATCHED_AT });

		const result = await backfillWayfinderRewards('admin', false);

		expect(result.rewarded).toBe(1);
		const row = watchRow(member.id);
		// Not `now` — the backfill must not rewrite history to the day it ran.
		expect(row?.watchedAt).toEqual(WATCHED_AT);
		expect(row).toMatchObject({ rewardEco: WELCOME_ECO, rewardXp: WELCOME_XP });
		expect(totals(member.id)).toEqual({ eco: WELCOME_ECO, xp: WELCOME_XP });
	});

	it('pays every unclaimed watch of any video — the members Offcoin never paid', async () => {
		const member = await seedUser(db, { puckstackUserId: null });
		await watch(member.id, WELCOME_VIDEO_ID);
		await watch(member.id, 'voting');

		const result = await backfillWayfinderRewards('admin', false);

		expect(result.rewarded).toBe(2);
		expect(totals(member.id)?.eco).toBe(WELCOME_ECO + VOTING_ECO);
	});

	it('pays nobody on a second run', async () => {
		const member = await seedUser(db, { introWatchedAt: WATCHED_AT });
		await backfillWayfinderRewards('admin', false);

		const second = await backfillWayfinderRewards('admin', false);

		expect(second).toMatchObject({ rewarded: 0, alreadyRewarded: 1, welcomeRowsCreated: 0 });
		expect(totals(member.id)?.eco).toBe(WELCOME_ECO);
	});

	it('leaves members who never watched alone', async () => {
		const never = await seedUser(db, { introWatchedAt: null });

		const result = await backfillWayfinderRewards('admin', false);

		expect(result.recipients.map((r) => r.userId)).not.toContain(never.id);
		expect(watchRow(never.id)).toBeUndefined();
	});

	it('does not re-pay a watch that is already settled', async () => {
		const member = await seedUser(db, { introWatchedAt: WATCHED_AT });
		await watch(member.id, WELCOME_VIDEO_ID, {
			rewardClaimedAt: new Date(),
			rewardedAt: new Date(),
			rewardEco: WELCOME_ECO,
			rewardXp: WELCOME_XP
		});

		const result = await backfillWayfinderRewards('admin', false);

		expect(result).toMatchObject({ rewarded: 0, alreadyRewarded: 1 });
		expect(totals(member.id)).toEqual({ eco: 0, xp: 0 });
	});

	it('reports a payout that died between claiming and settling, and does not pay it', async () => {
		const member = await seedUser(db, { introWatchedAt: WATCHED_AT });
		await watch(member.id, WELCOME_VIDEO_ID, {
			rewardClaimedAt: new Date('2026-03-02T09:00:00.000Z')
		});

		for (const dryRun of [true, false]) {
			const result = await backfillWayfinderRewards('admin', dryRun);
			expect(result.stuckClaims).toEqual([
				expect.objectContaining({ userId: member.id, videoId: WELCOME_VIDEO_ID })
			]);
			// Not counted as settled: nobody has been paid.
			expect(result).toMatchObject({ rewarded: 0, alreadyRewarded: 0 });
		}
		expect(totals(member.id)).toEqual({ eco: 0, xp: 0 });
	});

	it('does not pay members who have left', async () => {
		// Their balance was zeroed on the way out; paying now would hand a
		// returning member points from before they left.
		const withRow = await seedUser(db, { membershipStatus: 'exited' });
		await watch(withRow.id, WELCOME_VIDEO_ID);
		// Known only by `introWatchedAt`: not even a welcome row is written.
		const withoutRow = await seedUser(db, {
			introWatchedAt: WATCHED_AT,
			membershipStatus: 'exited'
		});

		const result = await backfillWayfinderRewards('admin', false);

		expect(result).toMatchObject({ rewarded: 0, skippedExited: 1, welcomeRowsCreated: 0 });
		expect(totals(withRow.id)).toEqual({ eco: 0, xp: 0 });
		expect(totals(withoutRow.id)).toEqual({ eco: 0, xp: 0 });
		const rows = db
			.select()
			.from(schema.wayfinderWatches)
			.where(eq(schema.wayfinderWatches.userId, withoutRow.id))
			.all();
		expect(rows).toHaveLength(0);
	});

	it('skips a watch of a video no longer in the catalogue', async () => {
		const member = await seedUser(db);
		await watch(member.id, 'retired-video');

		const result = await backfillWayfinderRewards('admin', false);

		expect(result).toMatchObject({ rewarded: 0, skippedNoReward: 1 });
	});
});
