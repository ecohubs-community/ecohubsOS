/**
 * Who in ecohubsOS is this Offcoin member, or this Puckstack user?
 *
 * Shared by the Offcoin importer (PR 2) and the Puckstack task importer
 * (PR 4), so it is pure: no database, no SvelteKit aliases. Both scripts run
 * under plain `node`, which is why this file imports nothing.
 *
 * Order, first hit wins:
 *  1. A Puckstack user id read from the member's Offcoin aliases — the
 *     workspace-scoped `puckstack:{workspace}:{id}` for our workspace, then the
 *     legacy `puckstack:{id}`. A scoped alias for another workspace is not ours.
 *  2. That id against `user.puckstack_user_id`.
 *  3. The Puckstack user's email against an ecohubsOS email, ignoring case —
 *     but never onto a user already linked to a *different* Puckstack id, which
 *     would hand one person's points to another.
 */

export interface TargetUser {
	id: string;
	email: string;
	puckstackUserId: string | null;
}

export type Resolution =
	| { userId: string; via: 'puckstack_id' | 'email'; puckstackUserId: string }
	| { userId: null; puckstackUserId: string | null; reason: string };

export interface ResolverInput {
	users: readonly TargetUser[];
	/** Our Puckstack workspace id (`workspaces.id`, not the slug). */
	workspaceId: string;
	/** Puckstack user id → email, when a Puckstack database is available. */
	puckstackEmails?: ReadonlyMap<string, string>;
}

export interface Resolver {
	resolveAliases(aliases: readonly string[]): Resolution;
	resolvePuckstackUser(puckstackUserId: string): Resolution;
}

/**
 * The Puckstack user id an alias list points at, scoped alias first. Returns
 * why there is none, so the report can say more than "unmatched".
 */
export function puckstackIdFromAliases(
	aliases: readonly string[],
	workspaceId: string
): { id: string } | { id: null; reason: string } {
	let legacy: string | null = null;
	let foreign = false;
	for (const alias of aliases) {
		const parts = alias.split(':');
		if (parts[0] !== 'puckstack') continue;
		if (parts.length === 3 && parts[2]) {
			if (parts[1] === workspaceId) return { id: parts[2] };
			foreign = true;
		} else if (parts.length === 2 && parts[1] && legacy === null) {
			legacy = parts[1];
		}
	}
	if (legacy !== null) return { id: legacy };
	return {
		id: null,
		reason: foreign ? "Only another workspace's Puckstack alias" : 'No Puckstack alias'
	};
}

export function createResolver({ users, workspaceId, puckstackEmails }: ResolverInput): Resolver {
	const byPuckstackId = new Map<string, TargetUser>();
	const byEmail = new Map<string, TargetUser[]>();
	for (const u of users) {
		if (u.puckstackUserId) byPuckstackId.set(u.puckstackUserId, u);
		const key = u.email.trim().toLowerCase();
		byEmail.set(key, [...(byEmail.get(key) ?? []), u]);
	}

	function resolvePuckstackUser(puckstackUserId: string): Resolution {
		const linked = byPuckstackId.get(puckstackUserId);
		if (linked) return { userId: linked.id, via: 'puckstack_id', puckstackUserId };

		const email = puckstackEmails?.get(puckstackUserId);
		if (!email) {
			return {
				userId: null,
				puckstackUserId,
				reason: puckstackEmails
					? 'No user has this Puckstack id, and Puckstack has no email for it'
					: 'No user has this Puckstack id (no Puckstack database to match by email)'
			};
		}

		const candidates = byEmail.get(email.trim().toLowerCase()) ?? [];
		if (candidates.length === 0) {
			return { userId: null, puckstackUserId, reason: 'No user with the Puckstack email' };
		}
		if (candidates.length > 1) {
			return { userId: null, puckstackUserId, reason: 'Several users share the Puckstack email' };
		}
		const [match] = candidates;
		if (match.puckstackUserId && match.puckstackUserId !== puckstackUserId) {
			return {
				userId: null,
				puckstackUserId,
				reason: 'The user with this email is linked to another Puckstack id'
			};
		}
		return { userId: match.id, via: 'email', puckstackUserId };
	}

	return {
		resolvePuckstackUser,
		resolveAliases(aliases) {
			const found = puckstackIdFromAliases(aliases, workspaceId);
			if (found.id === null) return { userId: null, puckstackUserId: null, reason: found.reason };
			return resolvePuckstackUser(found.id);
		}
	};
}
