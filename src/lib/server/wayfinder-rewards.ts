/**
 * Paying members for finishing a Wayfinder video.
 *
 * Deliberately not routed through {@link grantReward}. That function models one
 * person recognising another: it needs a human actor, refuses self-grants, caps
 * what an actor may hand out in a day, and announces every grant in Discord.
 * None of that describes a video reward, and forcing it through would either
 * exhaust a system actor's daily cap or bury real recognition under automated
 * noise. What it does share is the ratio — one ECO number sets both currencies,
 * so a video is worth the same here as anywhere else.
 *
 * The hard requirement is that a member cannot be paid twice for the same
 * video, ever — not by double-clicking, not by two tabs, not by a retried
 * request, and not by a backfill run twice. Two guards hold it, both in the
 * database: the claim is an UPDATE conditional on `reward_claimed_at` still
 * being null (the unique index on (user_id, video_id) means there is exactly
 * one row to claim), and the ledger credit's source is that watch row, so the
 * ledger's own unique index refuses a second payout for it.
 *
 * The claim, the settlement fields and the credit are one synchronous
 * transaction: a payout lands whole or not at all, so it can no longer stop
 * half-way between claiming and settling.
 */

import { db } from '$lib/server/db';
import { user as userTable, wayfinderWatches } from '$lib/server/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { creditTx, promoteAfterCredit, type LedgerResult } from '$lib/server/ledger';
import { xpFromEco } from '$lib/server/rewards';
import { findWayfinderVideo } from '$lib/wayfinder/videos';
import { recordParticipation } from '$lib/server/participation';
import { apiLogger } from '$lib/server/logger';

export interface VideoReward {
	eco: number;
	xp: number;
}

export type RewardOutcome =
	/** Paid just now. The only case that should raise a toast. */
	| { status: 'granted'; reward: VideoReward }
	/** Already settled, claimed by someone else, or no watch row. Not an error. */
	| { status: 'already' }
	/** Nothing was owed — see `reason`. */
	| { status: 'skipped'; reason: string }
	/** The payout could not be saved; nothing landed and the claim is still free. */
	| { status: 'failed'; reason: string; partial: false };

/**
 * Pay a member for a video they have already been recorded as watching.
 *
 * Expects the watch row to exist — {@link markVideoWatched} writes it first, so
 * that the thing being claimed is the same row that proves the watch. Returns
 * `skipped` rather than throwing when there is nothing to do, because every
 * caller here is a side effect of some other action succeeding.
 */
export async function rewardVideoWatch(userId: string, videoId: string): Promise<RewardOutcome> {
	const video = findWayfinderVideo(videoId);
	if (!video) return { status: 'skipped', reason: 'Video is not in the catalogue' };
	if (video.rewardEco <= 0) return { status: 'skipped', reason: 'Video carries no reward' };

	const eco = video.rewardEco;
	const xp = xpFromEco(eco);

	let credited: LedgerResult | 'exited' | null;
	try {
		credited = db.transaction((tx) => {
			const now = new Date();
			// Someone who has left is not paid, and their balance was zeroed on
			// the way out. Read inside the transaction so an exit cannot land
			// between this check and the credit.
			const status = tx
				.select({ status: userTable.membershipStatus })
				.from(userTable)
				.where(eq(userTable.id, userId))
				.get()?.status;
			if (status === 'exited') return 'exited' as const;
			// The claim. Conditional on `rewardClaimedAt` still being null, so if
			// two requests race, exactly one gets a row back.
			const [claimed] = tx
				.update(wayfinderWatches)
				.set({ rewardClaimedAt: now, rewardedAt: now, rewardEco: eco, rewardXp: xp })
				.where(
					and(
						eq(wayfinderWatches.userId, userId),
						eq(wayfinderWatches.videoId, videoId),
						isNull(wayfinderWatches.rewardClaimedAt)
					)
				)
				.returning({ id: wayfinderWatches.id })
				.all();
			// Already paid, or no watch row. Neither pays now.
			if (!claimed) return null;

			return creditTx(tx, userId, {
				eco,
				xp,
				kind: 'video',
				source: { type: 'wayfinder_watch', id: claimed.id },
				reason: `Wayfinder: ${video.title}`,
				at: now
			});
		});
	} catch (err) {
		apiLogger.error({ err, userId, videoId }, 'Wayfinder reward failed');
		return { status: 'failed', reason: 'The reward could not be saved', partial: false };
	}

	if (credited === 'exited') return { status: 'skipped', reason: 'Member has left' };
	if (!credited) return { status: 'already' };

	void promoteAfterCredit(credited);
	// Learning your way around is taking part.
	void recordParticipation(userId, 'xp');

	apiLogger.info({ userId, videoId, eco, xp }, 'Wayfinder video reward granted');

	return { status: 'granted', reward: { eco, xp } };
}
