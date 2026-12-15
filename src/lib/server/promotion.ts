/**
 * Trial → Member promotion, the one automatic role change in the system.
 *
 * It runs after every ledger credit that adds XP (`promoteAfterCredit` in
 * $lib/server/ledger), from a throttled retry in `hooks.server.ts` for a
 * promotion that failed, and from the admin promotion sweep. All three ask the
 * same question of the same row, so calling it often is safe.
 *
 * Promotion only grants rights, which is why it may run unattended. Every
 * downgrade waits for a human.
 */

import { db } from '$lib/server/db';
import { user as userTable, membershipEvents } from '$lib/server/db/schema';
import { and, eq, gte } from 'drizzle-orm';
import { POLICY, ROLE_GROUPS, parseGroupsJson, resolveRole } from '$lib/policy';
import {
	getAuthentikGroupByName,
	getAuthentikUserByEmail,
	addUserToAuthentikGroup
} from '$lib/server/authentik';
import { getLevel } from '$lib/utils/balances.utils';
import { ledgerLogger } from '$lib/server/logger';

export type PromotionOutcome =
	| { kind: 'promoted' }
	/** Under the level, not active, already a member, or no such user. */
	| { kind: 'not_eligible' }
	| { kind: 'failed'; error: string };

/**
 * Whether a member with these figures should be promoted. Pure, so the sweep's
 * dry run can report who *would* be promoted without touching Authentik.
 */
export function isEligibleForPromotion(
	u: Pick<typeof userTable.$inferSelect, 'groups' | 'membershipStatus'>,
	level: number
): boolean {
	if (level < POLICY.levels.memberFromLevel) return false;
	if (u.membershipStatus !== 'active') return false;
	return resolveRole(parseGroupsJson(u.groups)) === 'trial';
}

/**
 * Promotions in progress, by user. A credit's promotion and a request's retry
 * can fire for the same member at the same moment; without this both would
 * pass the eligibility read before either wrote, and the member would get two
 * audit rows. The app is one Node process, so a map is enough.
 */
const inFlight = new Map<string, Promise<PromotionOutcome>>();

/**
 * Grant the Member group if the member's XP earns it.
 *
 * The level is read from the row, never taken from the caller: a caller's
 * figure can be stale by the time Authentik answers, and a stale low level
 * would turn away someone a concurrent credit has just made eligible. The read
 * is synchronous, so each caller decides on the row as it is now.
 *
 * Never throws. Every caller is serving a request that has already succeeded
 * (or is a sweep that must keep going), and a failed promotion is retried by
 * the member's next request.
 */
export function promoteIfEligible(userId: string): Promise<PromotionOutcome> {
	let dbUser: typeof userTable.$inferSelect | undefined;
	try {
		dbUser = db.select().from(userTable).where(eq(userTable.id, userId)).get();
	} catch (err) {
		ledgerLogger.error({ err, userId }, 'Promotion failed');
		return Promise.resolve({ kind: 'failed', error: errorText(err) });
	}
	if (!dbUser || !isEligibleForPromotion(dbUser, getLevel(dbUser.xp))) {
		return Promise.resolve({ kind: 'not_eligible' });
	}

	const running = inFlight.get(userId);
	if (running) return running;

	const promotion = grantMember(dbUser).finally(() => inFlight.delete(userId));
	inFlight.set(userId, promotion);
	return promotion;
}

async function grantMember(dbUser: typeof userTable.$inferSelect): Promise<PromotionOutcome> {
	const userId = dbUser.id;
	const level = getLevel(dbUser.xp);
	try {
		const groupUuid = await getAuthentikGroupByName(ROLE_GROUPS.member);
		if (!groupUuid) {
			ledgerLogger.error({ group: ROLE_GROUPS.member }, 'Member group missing — cannot promote');
			return { kind: 'failed', error: 'Member group not found in Authentik' };
		}

		const authentikUserPk = await getAuthentikUserByEmail(dbUser.email);
		if (authentikUserPk === null) {
			ledgerLogger.error({ userId }, 'No Authentik user — cannot promote');
			return { kind: 'failed', error: 'No Authentik user for this email' };
		}

		// The lookups above took time: an exit or standby, or a manual promotion,
		// may have landed since the eligibility read. Granting now would hand the
		// Member group back to someone who has just left.
		if (!stillEligible(userId)) return { kind: 'not_eligible' };

		await addUserToAuthentikGroup(groupUuid, authentikUserPk);

		// Mirror locally so the new rights apply before their next OIDC login.
		// Re-read inside the transaction: the groups may have changed while
		// Authentik was answering.
		const mirrored = db.transaction((tx) => {
			const fresh = tx.select().from(userTable).where(eq(userTable.id, userId)).get();
			if (!fresh || fresh.membershipStatus !== 'active') return false;
			const groups = parseGroupsJson(fresh.groups);
			if (groups.includes(ROLE_GROUPS.member)) return false;
			const nextGroups = [...groups, ROLE_GROUPS.member];
			// One transaction: a group without its audit row would never be
			// repaired, because the next call sees a member and stops.
			tx.update(userTable)
				.set({ groups: JSON.stringify(nextGroups), updatedAt: new Date() })
				.where(eq(userTable.id, userId))
				.run();
			tx.insert(membershipEvents)
				.values({
					userId,
					fromRole: resolveRole(groups),
					toRole: resolveRole(nextGroups),
					reason: `Reached Level ${level}`,
					actorUserId: null // system-applied
				})
				.run();
			return true;
		});
		if (!mirrored) return { kind: 'not_eligible' };

		ledgerLogger.info({ userId, level }, 'Promoted to Member');
		return { kind: 'promoted' };
	} catch (err) {
		ledgerLogger.error({ err, userId }, 'Promotion failed');
		return { kind: 'failed', error: errorText(err) };
	}
}

function stillEligible(userId: string): boolean {
	const row = db.select().from(userTable).where(eq(userTable.id, userId)).get();
	return !!row && isEligibleForPromotion(row, getLevel(row.xp));
}

function errorText(err: unknown): string {
	return err instanceof Error ? err.message : 'Unknown error';
}

/** How long the request-path retry waits between attempts for one member. */
export const PROMOTION_RETRY_MS = 15 * 60 * 1000;

/** When each member's last retry ran. Bounded by the number of eligible members. */
const lastRetry = new Map<string, number>();

/**
 * The request-path backstop for a promotion that failed after a credit.
 *
 * Cheap enough to call on every request: an ineligible member costs a check on
 * the row already loaded, and an eligible one is attempted at most once per
 * {@link PROMOTION_RETRY_MS}, so a promotion that keeps failing (no Authentik
 * user, say) costs one Authentik round trip per quarter hour, not one per page.
 * Fire-and-forget; returns whether an attempt was started.
 */
export function retryPromotionIfDue(
	u: Pick<typeof userTable.$inferSelect, 'id' | 'xp' | 'groups' | 'membershipStatus'>,
	now: number = Date.now(),
	promote: (userId: string) => Promise<PromotionOutcome> = promoteIfEligible
): boolean {
	if (!isEligibleForPromotion(u, getLevel(u.xp))) return false;
	const last = lastRetry.get(u.id);
	if (last !== undefined && now - last < PROMOTION_RETRY_MS) return false;
	lastRetry.set(u.id, now);
	void promote(u.id);
	return true;
}

export interface SweepResult {
	/** Active trial members whose level earns Member, as found at the start. */
	eligible: { id: string; name: string; email: string; level: number }[];
	promoted: number;
	/** Became ineligible between the listing and the attempt (e.g. an exit). */
	skipped: number;
	failed: { id: string; email: string; error: string }[];
}

/**
 * The admin backstop for members who never come back to trigger the request
 * retry: promote every active trial member whose ledger level earns Member.
 * With `dryRun` it only lists them. One member at a time, so a large backlog
 * does not hit Authentik all at once.
 */
export async function sweepPromotions(dryRun: boolean): Promise<SweepResult> {
	const minXp = 100 * POLICY.levels.memberFromLevel ** 2;
	const rows = db
		.select()
		.from(userTable)
		.where(and(eq(userTable.membershipStatus, 'active'), gte(userTable.xp, minXp)))
		.all()
		.filter((u) => isEligibleForPromotion(u, getLevel(u.xp)));

	const result: SweepResult = {
		eligible: rows.map((u) => ({ id: u.id, name: u.name, email: u.email, level: getLevel(u.xp) })),
		promoted: 0,
		skipped: 0,
		failed: []
	};
	if (dryRun) return result;

	for (const u of rows) {
		const outcome = await promoteIfEligible(u.id);
		if (outcome.kind === 'promoted') result.promoted++;
		else if (outcome.kind === 'not_eligible') result.skipped++;
		else result.failed.push({ id: u.id, email: u.email, error: outcome.error });
	}
	ledgerLogger.info(
		{ eligible: rows.length, promoted: result.promoted, failed: result.failed.length },
		'Promotion sweep finished'
	);
	return result;
}
