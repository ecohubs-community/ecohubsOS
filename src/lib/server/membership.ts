/**
 * Server-side membership enforcement.
 *
 * `$lib/policy` decides and describes; this module is the half that throws.
 * Endpoints should reach for `requireCapability()` rather than hand-rolling
 * group checks, so that what the server enforces and what the UI explains can
 * never drift apart.
 */

import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import {
	can,
	resolveRole,
	type Capability,
	type CapabilityResult,
	type MemberContext,
	type MembershipStatus,
	type Role
} from '$lib/policy';
import { parseGroups } from '$lib/server/authz';
import { getLevel } from '$lib/utils/balances.utils';

type Locals = RequestEvent['locals'];

/**
 * Build the policy context for the current request.
 *
 * `level` is computed from the ledger's XP total on the user row. It never
 * decides an allow/deny on its own: authorization is settled by Authentik group
 * membership, so the level only shapes a denial *message* and the rules that
 * deliberately read it (e.g. task eligibility).
 *
 * `status` defaults to `active` only for the anonymous case; every account row
 * has the column with an `active` default.
 */
export function getMemberContext(
	locals: Locals,
	overrides: Partial<MemberContext> = {}
): MemberContext {
	return {
		groups: parseGroups(locals),
		status: locals.user?.membershipStatus ?? 'active',
		level: getLevel(locals.user?.xp ?? 0),
		...overrides
	};
}

/**
 * Evaluate a capability without throwing. Use when the endpoint wants to shape
 * its own response — e.g. returning the denial reason so the client can render a
 * "Request access" button for `needs_grant`.
 *
 * Returns a `needs_status` denial for unauthenticated callers, so the result is
 * always a well-formed decision; use {@link requireCapability} when you want the
 * 401/403 distinction handled for you.
 */
export function check(
	capability: Capability,
	locals: Locals,
	overrides?: Partial<MemberContext>
): CapabilityResult {
	return can(capability, getMemberContext(locals, overrides));
}

/** Boolean convenience for branches that genuinely don't need the reason. */
export function hasCapability(
	capability: Capability,
	locals: Locals,
	overrides?: Partial<MemberContext>
): boolean {
	return !!locals.user && check(capability, locals, overrides).allowed;
}

/**
 * Require a capability, or throw.
 *
 * - No session → **401**, matching the existing `requireAdmin` behaviour.
 * - Denied → **403** carrying the policy's member-facing message, so an API
 *   client and the UI say the same thing about the same refusal.
 *
 * Declared as an assertion so callers get `locals.user` narrowed to non-null
 * afterwards, the same as the `if (!locals.user) error(401)` line it replaces.
 */
export function requireCapability(
	capability: Capability,
	locals: Locals,
	overrides?: Partial<MemberContext>
): asserts locals is Locals & { user: NonNullable<Locals['user']> } {
	if (!locals.user) error(401, 'Unauthorized');

	const result = check(capability, locals, overrides);
	if (!result.allowed) error(403, result.message);
}

/** The caller's role, or `trial` when they hold none of the role groups. */
export function currentRole(locals: Locals): Role {
	return resolveRole(parseGroups(locals));
}

/** The caller's membership status. See {@link getMemberContext} on the fallback. */
export function currentStatus(locals: Locals): MembershipStatus {
	return getMemberContext(locals).status;
}
