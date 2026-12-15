/**
 * Pay every unpaid Wayfinder watch, once. Run at cutover, then whenever needed.
 *
 * Two gaps close here. Members who watched the welcome video before Wayfinder
 * rewards existed have only `user.introWatchedAt`, so they first get the watch
 * row that holds the reward, dated to when they actually watched. And members
 * who were never paid because they had no Offcoin link (the old reward path
 * left their claim untaken, waiting for a link that for most never came) have
 * unclaimed rows for any video. With the local ledger everyone can be paid, so
 * the sweep pays every unclaimed row.
 *
 * Safe to re-run. Each payout goes through {@link rewardVideoWatch}, whose
 * claim and ledger source both refuse a second payment for the same watch —
 * that guard, not this function's bookkeeping, is what makes running it twice
 * harmless.
 *
 * Deliberately conservative:
 *
 * - Members with no `introWatchedAt` get no welcome row: paying them would be
 *   inventing a watch.
 * - Exited members are not paid; their balance was zeroed on the way out.
 * - Rows claimed but never settled are payouts that died mid-flight in the
 *   Offcoin era. Whether they landed is only knowable from Offcoin's records,
 *   and releasing one that did would pay twice, so they are reported for a
 *   human and never retried.
 */

import { db } from '$lib/server/db';
import { user as userTable, wayfinderWatches } from '$lib/server/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { WELCOME_VIDEO_ID, findWayfinderVideo } from '$lib/wayfinder/videos';
import { rewardVideoWatch } from '$lib/server/wayfinder-rewards';
import { xpFromEco } from '$lib/server/rewards';
import { apiLogger } from '$lib/server/logger';

export interface WayfinderBackfillResult {
	/** Welcome-video rows written for members known only by `introWatchedAt`. */
	welcomeRowsCreated: number;
	/** Watches paid by this run (or that would be, on a dry run). */
	rewarded: number;
	/** Watches already settled before this run. */
	alreadyRewarded: number;
	/** Unclaimed watches of members who have left. Not paid. */
	skippedExited: number;
	/** Unclaimed watches of a video no longer in the catalogue, or paying nothing. */
	skippedNoReward: number;
	/**
	 * Rows claimed but never settled — an Offcoin-era payout that died between
	 * the Offcoin call and the write recording it. Each needs a human to check
	 * Offcoin's records and then clear or settle the row by hand.
	 */
	stuckClaims: { userId: string; videoId: string; claimedAt: string }[];
	/** Total ECO and XP this run moved (or would move, on a dry run). */
	totalEco: number;
	totalXp: number;
	/**
	 * Who was (or would be) paid, per watch. Read this before a real run — it is
	 * the list of people about to receive ECO and XP.
	 */
	recipients: {
		userId: string;
		name: string;
		email: string;
		videoId: string;
		watchedAt: string;
		eco: number;
		xp: number;
	}[];
	failed: { email: string; videoId: string; error: string }[];
}

interface Payable {
	userId: string;
	videoId: string;
	watchedAt: Date;
}

export async function backfillWayfinderRewards(
	actorUserId: string | null,
	dryRun = false
): Promise<WayfinderBackfillResult> {
	const result: WayfinderBackfillResult = {
		welcomeRowsCreated: 0,
		rewarded: 0,
		alreadyRewarded: 0,
		skippedExited: 0,
		skippedNoReward: 0,
		stuckClaims: [],
		totalEco: 0,
		totalXp: 0,
		recipients: [],
		failed: []
	};

	const users = db.select().from(userTable).all();
	const byId = new Map(users.map((u) => [u.id, u]));
	const watches = db.select().from(wayfinderWatches).all();

	result.alreadyRewarded = watches.filter((w) => w.rewardedAt).length;
	result.stuckClaims = watches
		.filter((w) => w.rewardClaimedAt && !w.rewardedAt)
		.map((w) => ({
			userId: w.userId,
			videoId: w.videoId,
			claimedAt: w.rewardClaimedAt!.toISOString()
		}));

	// 1. Welcome rows for members who watched before this table existed. Dated
	//    to when they watched; conflict-tolerant so an existing row is kept.
	const hasWelcomeRow = new Set(
		watches.filter((w) => w.videoId === WELCOME_VIDEO_ID).map((w) => w.userId)
	);
	const missingWelcome: Payable[] = users
		.filter((u) => u.introWatchedAt && u.membershipStatus !== 'exited' && !hasWelcomeRow.has(u.id))
		.map((u) => ({ userId: u.id, videoId: WELCOME_VIDEO_ID, watchedAt: u.introWatchedAt! }));

	if (!dryRun && missingWelcome.length > 0) {
		const created = db
			.insert(wayfinderWatches)
			.values(missingWelcome)
			.onConflictDoNothing()
			.returning({ id: wayfinderWatches.id })
			.all();
		result.welcomeRowsCreated = created.length;
	} else {
		result.welcomeRowsCreated = missingWelcome.length;
	}

	// 2. Every unclaimed watch, plus (on a dry run) the welcome rows not yet written.
	const payable: Payable[] = [
		...watches.filter((w) => !w.rewardClaimedAt),
		...(dryRun ? missingWelcome : [])
	];
	if (!dryRun) {
		// The rows just written are unclaimed too; read them back rather than
		// assume, so a concurrent watch cannot be double-listed.
		const fresh = db
			.select()
			.from(wayfinderWatches)
			.where(
				and(
					eq(wayfinderWatches.videoId, WELCOME_VIDEO_ID),
					isNull(wayfinderWatches.rewardClaimedAt)
				)
			)
			.all();
		const listed = new Set(payable.map((p) => `${p.userId}:${p.videoId}`));
		for (const w of fresh) if (!listed.has(`${w.userId}:${w.videoId}`)) payable.push(w);
	}

	for (const watch of payable) {
		const member = byId.get(watch.userId);
		if (!member) continue;
		if (member.membershipStatus === 'exited') {
			result.skippedExited++;
			continue;
		}
		const video = findWayfinderVideo(watch.videoId);
		if (!video || video.rewardEco <= 0) {
			result.skippedNoReward++;
			continue;
		}

		const entry = {
			userId: member.id,
			name: member.name,
			email: member.email,
			videoId: watch.videoId,
			watchedAt: watch.watchedAt.toISOString(),
			eco: video.rewardEco,
			xp: xpFromEco(video.rewardEco)
		};

		if (dryRun) {
			result.rewarded++;
			result.totalEco += entry.eco;
			result.totalXp += entry.xp;
			result.recipients.push(entry);
			continue;
		}

		const outcome = await rewardVideoWatch(member.id, watch.videoId);
		if (outcome.status === 'granted') {
			result.rewarded++;
			result.totalEco += outcome.reward.eco;
			result.totalXp += outcome.reward.xp;
			result.recipients.push({ ...entry, ...outcome.reward });
		} else if (outcome.status === 'failed') {
			result.failed.push({ email: member.email, videoId: watch.videoId, error: outcome.reason });
		}
		// 'already': paid by a concurrent request since the read above. Nothing to do.
	}

	apiLogger.info(
		{
			actorUserId,
			dryRun,
			welcomeRowsCreated: result.welcomeRowsCreated,
			rewarded: result.rewarded,
			alreadyRewarded: result.alreadyRewarded,
			skippedExited: result.skippedExited,
			stuckClaims: result.stuckClaims.length,
			totalEco: result.totalEco,
			totalXp: result.totalXp,
			failed: result.failed.length
		},
		'Wayfinder reward backfill'
	);

	return result;
}
