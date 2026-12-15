/**
 * Wayfinder video rewards against a real database.
 *
 * The whole point of this module is a guarantee — a member cannot be paid twice
 * for the same video, ever — and that guarantee lives in the database rather
 * than in the control flow. So it can only be tested against real rows: a mock
 * would just replay whatever ordering the test imagined.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser, withFailingInserts } from './test/fixture';
import { and, eq } from 'drizzle-orm';
import * as schema from './db/schema';

const { db, client } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const promotion = vi.hoisted(() => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' as const }))
}));
vi.mock('$lib/server/promotion', () => promotion);

const { rewardVideoWatch } = await import('./wayfinder-rewards');
const { WELCOME_VIDEO_ID, findWayfinderVideo } = await import('$lib/wayfinder/videos');

/** The welcome video's configured payout, so the tests follow the catalogue. */
const WELCOME_ECO = findWayfinderVideo(WELCOME_VIDEO_ID)!.rewardEco;
const WELCOME_XP = Math.round(WELCOME_ECO * 1.5);

beforeEach(() => vi.clearAllMocks());

/** A member with a watch row for the welcome video, ready to be paid. */
async function watcher(over: Partial<typeof schema.user.$inferInsert> = {}) {
	const member = await seedUser(db, over);
	await db
		.insert(schema.wayfinderWatches)
		.values({ userId: member.id, videoId: WELCOME_VIDEO_ID, watchedAt: new Date() });
	return member;
}

function watchRow(userId: string) {
	return db
		.select()
		.from(schema.wayfinderWatches)
		.where(
			and(
				eq(schema.wayfinderWatches.userId, userId),
				eq(schema.wayfinderWatches.videoId, WELCOME_VIDEO_ID)
			)
		)
		.get();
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

describe('paying for a watched video', () => {
	it('credits both currencies against the watch row and settles it', async () => {
		const member = await watcher();

		const outcome = await rewardVideoWatch(member.id, WELCOME_VIDEO_ID);

		expect(outcome).toEqual({ status: 'granted', reward: { eco: WELCOME_ECO, xp: WELCOME_XP } });
		const row = watchRow(member.id);
		expect(row?.rewardClaimedAt).toBeInstanceOf(Date);
		expect(row?.rewardedAt).toBeInstanceOf(Date);
		expect(row).toMatchObject({ rewardEco: WELCOME_ECO, rewardXp: WELCOME_XP });
		expect(ledgerFor(member.id)).toEqual([
			expect.objectContaining({
				kind: 'video',
				eco: WELCOME_ECO,
				xp: WELCOME_XP,
				sourceType: 'wayfinder_watch',
				sourceId: row!.id
			})
		]);
		expect(totals(member.id)).toEqual({ eco: WELCOME_ECO, xp: WELCOME_XP });
		expect(promotion.promoteIfEligible).toHaveBeenCalledWith(member.id);
	});

	it('pays a member who never had a Puckstack id', async () => {
		const member = await watcher({ puckstackUserId: null });

		const outcome = await rewardVideoWatch(member.id, WELCOME_VIDEO_ID);

		expect(outcome.status).toBe('granted');
		expect(totals(member.id)?.eco).toBe(WELCOME_ECO);
	});
});

describe('the once-only guarantee', () => {
	it('pays nothing the second time', async () => {
		const member = await watcher();
		await rewardVideoWatch(member.id, WELCOME_VIDEO_ID);

		const second = await rewardVideoWatch(member.id, WELCOME_VIDEO_ID);

		expect(second).toEqual({ status: 'already' });
		expect(ledgerFor(member.id)).toHaveLength(1);
	});

	it('pays once when two requests race', async () => {
		const member = await watcher();

		// Two tabs, a double-click, or a retried request. Exactly one may win.
		const outcomes = await Promise.all([
			rewardVideoWatch(member.id, WELCOME_VIDEO_ID),
			rewardVideoWatch(member.id, WELCOME_VIDEO_ID)
		]);

		expect(outcomes.filter((o) => o.status === 'granted')).toHaveLength(1);
		expect(outcomes.filter((o) => o.status === 'already')).toHaveLength(1);
		expect(ledgerFor(member.id)).toHaveLength(1);
	});

	it('will not pay for a video with no watch row', async () => {
		// Nothing to claim means nothing to pay — the row is the evidence that
		// the video was actually watched.
		const member = await seedUser(db);

		expect(await rewardVideoWatch(member.id, WELCOME_VIDEO_ID)).toEqual({ status: 'already' });
		expect(ledgerFor(member.id)).toHaveLength(0);
	});

	it('will not pay a row claimed in the Offcoin era but never settled', async () => {
		// A payout that died mid-flight before the ledger. Whether it landed is
		// only knowable from Offcoin's records, so it stays a human's call.
		const member = await watcher();
		await db
			.update(schema.wayfinderWatches)
			.set({ rewardClaimedAt: new Date() })
			.where(eq(schema.wayfinderWatches.userId, member.id));

		expect(await rewardVideoWatch(member.id, WELCOME_VIDEO_ID)).toEqual({ status: 'already' });
		expect(ledgerFor(member.id)).toHaveLength(0);
	});

	it('does not pay a member who has left', async () => {
		const member = await watcher({ membershipStatus: 'exited' });

		expect(await rewardVideoWatch(member.id, WELCOME_VIDEO_ID)).toEqual({
			status: 'skipped',
			reason: 'Member has left'
		});
		expect(watchRow(member.id)?.rewardClaimedAt).toBeNull();
		expect(ledgerFor(member.id)).toHaveLength(0);
	});

	it('refuses a video that is not in the catalogue', async () => {
		const member = await watcher();

		expect(await rewardVideoWatch(member.id, 'not-a-video')).toEqual({
			status: 'skipped',
			reason: 'Video is not in the catalogue'
		});
	});
});

describe('when the payout cannot be saved', () => {
	it('leaves no claim and no credit behind, so a retry pays', async () => {
		const member = await watcher();

		let first;
		await withFailingInserts(client, 'ledger_entries', async () => {
			first = await rewardVideoWatch(member.id, WELCOME_VIDEO_ID);
		});

		expect(first).toEqual({
			status: 'failed',
			reason: 'The reward could not be saved',
			partial: false
		});
		expect(watchRow(member.id)?.rewardClaimedAt).toBeNull();
		expect(totals(member.id)).toEqual({ eco: 0, xp: 0 });

		const retry = await rewardVideoWatch(member.id, WELCOME_VIDEO_ID);
		expect(retry.status).toBe('granted');
		expect(ledgerFor(member.id)).toHaveLength(1);
	});
});
