import { json, error } from '@sveltejs/kit';
import { requireCapability } from '$lib/server/membership';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { user, applications, session } from '$lib/server/db/schema';
import { desc, isNotNull, max } from 'drizzle-orm';
import { completionRequiredSubstepIds } from '$lib/onboarding/stepManager';
import { daysSinceParticipation } from '$lib/server/participation';
import { getLevel } from '$lib/utils/balances.utils';

export const GET: RequestHandler = async ({ locals }) => {
	// This route returns every member's email, level, balance and login history,
	// so it gates on the policy rather than re-deriving one. The hand-rolled
	// group check it replaces read the same group but knew nothing about
	// membership status, so a standby admin still passed it — `admin.apps`
	// requires `active`, and that difference is the whole reason for having one
	// place where the rule lives.
	requireCapability('admin.apps', locals);

	try {
		// Fetch all users
		const allUsers = await db.query.user.findMany({
			orderBy: [desc(user.createdAt)]
		});

		const userEmails = new Set(allUsers.map((u) => u.email.toLowerCase()));

		// Last login, from the session table rather than `user.updatedAt`.
		//
		// updatedAt was only ever a proxy, and a poor one: *any* write moves it —
		// a profile edit, a group change, participation bookkeeping. The membership
		// backfill made that plain by stamping ten accounts at once, so the column
		// read "logged in today" for people who had not logged in at all.
		//
		// A session row is created when someone actually signs in, so max(created_at)
		// is the real thing. Null means no session on record — including members
		// whose sessions were revoked on exit, which is the truthful answer.
		const lastSessions = await db
			.select({ userId: session.userId, at: max(session.createdAt) })
			.from(session)
			.groupBy(session.userId);
		const lastLoginByUser = new Map<string, Date | null>(
			lastSessions.map((r) => [
				r.userId,
				// max() bypasses drizzle's timestamp decoding, so revive the raw value.
				r.at === null || r.at === undefined
					? null
					: r.at instanceof Date
						? r.at
						: new Date(Number(r.at) * 1000)
			])
		);

		const members = allUsers.map((u) => {
			// Parse groups if stored as string
			let groups: string[] = [];
			try {
				groups = u.groups ? JSON.parse(u.groups) : [];
			} catch (e) {
				// fallback if not json
				if (typeof u.groups === 'string') groups = [u.groups];
			}

			// Determine onboarding status by merging the member's completed
			// substeps with the CURRENT required flow. Deriving from progress
			// (rather than the onboardingCompletedAt timestamp alone) means a
			// member who finished an older, longer flow — whose steps have
			// since been removed — is correctly shown as Complete instead of
			// being stuck on "In Progress".
			let progress: Record<string, string> = {};
			try {
				progress = u.onboardingProgress ? JSON.parse(u.onboardingProgress) : {};
			} catch {
				progress = {};
			}
			const requiredIds = completionRequiredSubstepIds();
			const pendingSteps = requiredIds.filter((id) => !progress[id]);
			const hasAnyProgress = Object.keys(progress).length > 0;

			let onboardingStatus: 'Not Started' | 'In Progress' | 'Complete' = 'Not Started';
			if (u.onboardingCompletedAt || (requiredIds.length > 0 && pendingSteps.length === 0)) {
				onboardingStatus = 'Complete';
			} else if (hasAnyProgress || u.onboardingStartedAt) {
				onboardingStatus = 'In Progress';
			}

			return {
				id: u.id,
				name: u.name,
				email: u.email,
				groups: groups,
				// Role is derived from groups on the client; status is not derivable,
				// and a members list that cannot show standby or exited is misleading
				// now that those states exist.
				membershipStatus: (u.membershipStatus ?? 'active') as 'active' | 'standby' | 'exited',
				lastLogin: lastLoginByUser.get(u.id)?.toISOString() ?? null,
				onboardingStatus,
				onboardingPending: pendingSteps,
				onboardingProgress: u.onboardingProgress,
				onboardingStartedAt: u.onboardingStartedAt?.toISOString() || null,
				onboardingCompletedAt: u.onboardingCompletedAt?.toISOString() || null,
				// Balances from the ledger, kept on the user row in the same
				// transaction as each entry. Only a pending login (no account) has none.
				xp: u.xp as number | null,
				eco: u.eco as number | null,
				level: getLevel(u.xp) as number | null,
				avatarUrl: u.image,
				walletAddress: u.walletAddress || null,
				introWatchedAt: u.introWatchedAt?.toISOString() ?? null,
				lastParticipationAt: u.lastParticipationAt?.toISOString() ?? null,
				lastParticipationSource: u.lastParticipationSource ?? null,
				daysSinceParticipation: daysSinceParticipation(u.lastParticipationAt ?? null),
				pendingLogin: false
			};
		});

		// Fetch approved applicants who received confirmation email but never logged in
		const approvedApplicants = await db
			.select()
			.from(applications)
			.where(isNotNull(applications.confirmationEmailSentAt))
			.orderBy(desc(applications.submittedAt));

		const pendingLoginMembers = approvedApplicants
			.filter((app) => !userEmails.has(app.email.toLowerCase()))
			.map((app) => ({
				id: `pending-${app.id}`,
				name: app.fullName,
				email: app.email,
				groups: [],
				membershipStatus: 'active' as const,
				lastLogin: null,
				onboardingStatus: 'Pending Login' as const,
				onboardingPending: [] as string[],
				onboardingProgress: '',
				onboardingStartedAt: null,
				onboardingCompletedAt: null,
				xp: null,
				eco: null,
				level: null,
				avatarUrl: null,
				walletAddress: null,
				introWatchedAt: null,
				// Never logged in, so no participation signal can exist yet.
				lastParticipationAt: null,
				lastParticipationSource: null,
				daysSinceParticipation: null,
				pendingLogin: true,
				inviteSentAt: app.confirmationEmailSentAt
			}));

		return json({ members: [...members, ...pendingLoginMembers] });
	} catch (e) {
		console.error('Error fetching members:', e);
		error(500, 'Internal Server Error');
	}
};
