import { redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { LayoutServerLoad } from './$types';
import { authLogger } from '$lib/server/logger';
import { getOnboardingProgress } from '$lib/server/onboarding';
import { getMemberContext, currentRole } from '$lib/server/membership';
import { MAIN_NAV, TOOLS_NAV, ORG_NAV, ADMIN_NAV, visible } from '$lib/nav';
import { toBalances } from '$lib/utils/balances.utils';

/**
 * Safely parse JSON with fallback to default value
 */
function safeJsonParse<T>(json: string | null | undefined, fallback: T): T {
	if (!json) return fallback;
	try {
		return JSON.parse(json) as T;
	} catch (err) {
		authLogger.warn({ err, json }, 'Failed to parse JSON field');
		return fallback;
	}
}

export const load: LayoutServerLoad = async ({ locals }) => {
	// Redirect to login if not authenticated
	if (!locals.user) {
		redirect(303, '/login');
	}

	// Fetch onboarding progress (stored + auto-detected from wallet/safe/discord)
	const onboardingProgress = await getOnboardingProgress(locals.user.id);

	// The sidebar is filtered here, with the same policy the pages enforce, so
	// nobody is shown a link to a page that would turn them away.
	const ctx = getMemberContext(locals);
	const role = currentRole(locals);
	// Email, password and sessions are Authentik's; its user settings page lives
	// at the root of the issuer's host.
	let accountUrl: string | null = null;
	try {
		if (env.AUTHENTIK_ISSUER_URL)
			accountUrl = new URL('/if/user/', env.AUTHENTIK_ISSUER_URL).toString();
	} catch {
		accountUrl = null;
	}

	const nav = {
		main: visible(MAIN_NAV, ctx, role),
		tools: visible(TOOLS_NAV, ctx, role),
		org: visible(ORG_NAV, ctx, role),
		admin: visible(ADMIN_NAV, ctx, role)
	};

	// Parse JSON fields for client with safe fallbacks
	return {
		user: {
			id: locals.user.id,
			name: locals.user.name,
			email: locals.user.email,
			emailVerified: locals.user.emailVerified,
			image: locals.user.image,
			groups: safeJsonParse<string[]>(locals.user.groups, []),
			roles: safeJsonParse<string[]>(locals.user.roles, []),
			walletAddress: locals.user.walletAddress,
			displayName: locals.user.displayName,
			avatar: locals.user.avatar,
			bio: locals.user.bio,
			languages: locals.user.languages,
			location: locals.user.location,
			contribution: locals.user.contribution,
			showOnWebsite: locals.user.showOnWebsite ?? true,
			safeOwnerStatus: locals.user.safeOwnerStatus,
			safeRole: locals.user.safeRole,
			safeRoleStatus: locals.user.safeRoleStatus,
			puckstackUserId: locals.user.puckstackUserId,
			meetingSchedulingUrl: locals.user.meetingSchedulingUrl,
			introWatchedAt: locals.user.introWatchedAt?.toISOString() ?? null,
			membershipStatus: locals.user.membershipStatus ?? 'active',
			level: ctx.level
		},
		// The header and Home read these. Rerun on `invalidateAll()`, which the
		// Wayfinder store calls after a paid video so the header moves at once.
		balances: toBalances(locals.user),
		onboardingProgress,
		role,
		nav,
		accountUrl
	};
};
