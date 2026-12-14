/**
 * Granting XP and ECO.
 *
 * Two things make this more than a "say thank you" button.
 *
 * XP decides when a trial member becomes a full one, so handing it out is
 * closer to granting rights than to praise — hence the caps, the ban on
 * self-grants, and the requirement for a reason.
 *
 * And a reward that only the giver and receiver see is patronage. Every grant
 * is announced in Discord with who, whom, how much and why, so the community
 * can see how recognition is actually being distributed.
 */

import { db } from '$lib/server/db';
import { rewardGrants, user as userTable } from '$lib/server/db/schema';
import { and, desc, eq, gte, sum } from 'drizzle-orm';
import { POLICY } from '$lib/policy';
import {
	creditTx,
	levelChange,
	promoteAfterCredit,
	type LedgerResult,
	type LedgerTx
} from '$lib/server/ledger';
import { sendDiscordMessage } from '$lib/server/discord';
import { recordParticipation } from '$lib/server/participation';
import { apiLogger } from '$lib/server/logger';

const DAY_MS = 86_400_000;

/**
 * XP earned for a given ECO amount.
 *
 * The same ratio as task rewards, so the same contribution is worth the same
 * wherever it is recognised. Rounds half-up and clamps at zero.
 */
export function xpFromEco(eco: number): number {
	return Math.max(0, Math.round(eco * POLICY.grants.ecoToXpRatio));
}

/** The largest ECO a single grant may carry, given both caps. */
export function maxEcoPerGrant(): number {
	const fromXpCap = Math.floor(POLICY.grants.maxXpPerGrant / POLICY.grants.ecoToXpRatio);
	return Math.min(POLICY.grants.maxEcoPerGrant, fromXpCap);
}

export interface GrantInput {
	recipientUserId: string;
	actorUserId: string;
	eco: number;
	reason: string;
}

export interface GrantResult {
	ok: boolean;
	error?: string;
	grantId?: string;
	eco?: number;
	xp?: number;
	/** True when the XP pushed them over a level boundary. */
	levelledUp?: boolean;
	newLevel?: number;
	/** Whether the Discord post went out. */
	announced?: boolean;
}

/** XP a steward has granted in the 24 hours before `now`. */
function xpGrantedSince(tx: LedgerTx | typeof db, actorUserId: string, now: Date): number {
	const since = new Date(now.getTime() - DAY_MS);
	const row = tx
		.select({ xp: sum(rewardGrants.xp) })
		.from(rewardGrants)
		.where(and(eq(rewardGrants.actorUserId, actorUserId), gte(rewardGrants.createdAt, since)))
		.get();
	return Number(row?.xp ?? 0);
}

/** XP a steward has already granted today, against the daily cap. */
export async function xpGrantedToday(actorUserId: string, now: Date = new Date()): Promise<number> {
	return xpGrantedSince(db, actorUserId, now);
}

/** Refused inside the transaction; carries the member-facing message out. */
class GrantRefused extends Error {}

/**
 * Validate and apply a grant.
 *
 * The daily-cap sum, the `reward_grants` row and the ledger credit are one
 * synchronous transaction: a grant either lands whole or not at all, and two
 * grants sent at once by the same steward cannot both pass the cap.
 */
export async function grantReward(input: GrantInput): Promise<GrantResult> {
	const eco = Math.floor(input.eco);
	const reason = input.reason.trim();

	// NaN is the one amount that survives every check below — `NaN <= 0`,
	// `NaN > max` and the daily-cap comparison are all false. Not reachable
	// through the API, since JSON has no NaN literal, but the function is
	// exported and NaN falls out of arithmetic on a missing field. (±Infinity
	// needs no guard: the checks below already catch both.)
	if (Number.isNaN(eco)) {
		return { ok: false, error: 'Grants must be a positive amount' };
	}

	if (!POLICY.grants.allowNegative && eco <= 0) {
		return { ok: false, error: 'Grants must be a positive amount' };
	}
	if (eco > maxEcoPerGrant()) {
		return { ok: false, error: `A single grant cannot exceed ${maxEcoPerGrant()} ECO` };
	}
	if (reason.length < 5) {
		return { ok: false, error: 'Please say what this is for — it goes in the Discord post' };
	}
	if (!POLICY.grants.allowSelfGrant && input.recipientUserId === input.actorUserId) {
		return { ok: false, error: 'You cannot grant rewards to yourself' };
	}

	const xp = xpFromEco(eco);

	const [recipient, actor] = await Promise.all([
		db.query.user.findFirst({ where: eq(userTable.id, input.recipientUserId) }),
		db.query.user.findFirst({ where: eq(userTable.id, input.actorUserId) })
	]);

	if (!recipient) return { ok: false, error: 'Member not found' };
	if (recipient.membershipStatus === 'exited') {
		return { ok: false, error: 'This member has left the community' };
	}

	let grantId: string;
	let credited: LedgerResult;
	try {
		({ grantId, credited } = db.transaction((tx) => {
			const now = new Date();
			// Status again, inside the transaction: an exit that landed since the
			// read above has already zeroed their balance, and a credit after it
			// would leave someone who left holding points.
			const status = tx
				.select({ status: userTable.membershipStatus })
				.from(userTable)
				.where(eq(userTable.id, recipient.id))
				.get()?.status;
			if (status === 'exited') throw new GrantRefused('This member has left the community');
			const alreadyToday = xpGrantedSince(tx, input.actorUserId, now);
			if (alreadyToday + xp > POLICY.grants.maxXpPerActorPerDay) {
				const left = Math.max(0, POLICY.grants.maxXpPerActorPerDay - alreadyToday);
				throw new GrantRefused(`That would pass your daily limit — ${left} XP left today`);
			}

			const [grant] = tx
				.insert(rewardGrants)
				.values({
					recipientUserId: recipient.id,
					actorUserId: input.actorUserId,
					eco,
					xp,
					reason,
					createdAt: now
				})
				.returning({ id: rewardGrants.id })
				.all();

			const credited = creditTx(tx, recipient.id, {
				eco,
				xp,
				kind: 'grant',
				source: { type: 'reward_grant', id: grant.id },
				actorId: input.actorUserId,
				reason,
				at: now
			});
			return { grantId: grant.id, credited };
		}));
	} catch (err) {
		if (err instanceof GrantRefused) return { ok: false, error: err.message };
		apiLogger.error({ err, recipientId: recipient.id }, 'Grant failed');
		return { ok: false, error: 'The grant could not be saved — nothing was given. Try again.' };
	}

	void promoteAfterCredit(credited);

	const { from, to } = levelChange(credited.before, credited.after);
	const levelledUp = to > from;
	const newLevel = to;

	// Receiving recognition is participation — someone did something to earn it.
	void recordParticipation(recipient.id, 'xp');

	const announced = await announce(grantId, {
		recipient: recipient.displayName?.trim() || recipient.name,
		actor: actor?.displayName?.trim() || actor?.name || 'A steward',
		eco,
		xp,
		reason,
		levelledUp,
		newLevel
	});

	apiLogger.info(
		{ grantId, recipientId: recipient.id, actorUserId: input.actorUserId, eco, xp },
		'Reward granted'
	);

	return { ok: true, grantId, eco, xp, levelledUp, newLevel, announced };
}

/**
 * Post the grant to Discord.
 *
 * Best-effort: a Discord outage must not undo a grant that already landed. `announcedAt` records whether it got through, so a missing post is
 * visible rather than assumed.
 */
async function announce(
	grantId: string,
	detail: {
		recipient: string;
		actor: string;
		eco: number;
		xp: number;
		reason: string;
		levelledUp: boolean;
		newLevel?: number;
	}
): Promise<boolean> {
	const lines = [
		`🌱 **${detail.actor}** recognised **${detail.recipient}** — ${detail.eco} ECO / ${detail.xp} XP`,
		`> ${detail.reason}`
	];
	if (detail.levelledUp && detail.newLevel !== undefined) {
		lines.push(`🎉 That takes ${detail.recipient} to **Level ${detail.newLevel}**.`);
	}

	try {
		const ok = await sendDiscordMessage({ content: lines.join('\n') });
		if (!ok) return false;
		await db
			.update(rewardGrants)
			.set({ announcedAt: new Date() })
			.where(eq(rewardGrants.id, grantId));
		return true;
	} catch (err) {
		apiLogger.error({ err, grantId }, 'Grant announcement failed');
		return false;
	}
}

export interface GrantRow {
	id: string;
	recipientName: string;
	actorName: string;
	eco: number;
	xp: number;
	reason: string;
	announced: boolean;
	createdAt: string | null;
}

/** Recent grants, for the app's activity list. */
export async function listRecentGrants(limit = 25): Promise<GrantRow[]> {
	const rows = await db
		.select()
		.from(rewardGrants)
		.orderBy(desc(rewardGrants.createdAt))
		.limit(limit);
	if (rows.length === 0) return [];

	const users = await db.select().from(userTable);
	const nameOf = (id: string) => {
		const u = users.find((x) => x.id === id);
		return u ? u.displayName?.trim() || u.name : 'Unknown';
	};

	return rows.map((r) => ({
		id: r.id,
		recipientName: nameOf(r.recipientUserId),
		actorName: nameOf(r.actorUserId),
		eco: r.eco,
		xp: r.xp,
		reason: r.reason,
		announced: !!r.announcedAt,
		createdAt: r.createdAt?.toISOString() ?? null
	}));
}
