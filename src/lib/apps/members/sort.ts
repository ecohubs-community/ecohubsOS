import { resolveRole, type Role } from '$lib/policy';

/**
 * Sorting for the admin Members list.
 *
 * Each column has the direction a first click should give: names A to Z,
 * roles from admins down, onboarding from least done, last login and points
 * from the most. Missing values (never logged in, no Offcoin data, not yet an
 * account) always go to the end, whichever way the list is turned, so a
 * reversed sort never opens on a wall of dashes.
 */
export type SortKey = 'name' | 'role' | 'onboarding' | 'lastLogin' | 'xp';
export type SortDir = 'asc' | 'desc';

export interface SortableMember {
	name: string;
	groups: string[];
	pendingLogin?: boolean;
	onboardingStatus: string;
	onboardingPending?: string[];
	lastLogin: string | null;
	xp: number | null;
}

export const DEFAULT_DIR: Record<SortKey, SortDir> = {
	name: 'asc',
	role: 'desc',
	onboarding: 'asc',
	lastLogin: 'desc',
	xp: 'desc'
};

const ROLE_RANK: Record<Role, number> = { trial: 0, member: 1, steward: 2, admin: 3 };

/** How far along onboarding is: 0 not started, 1 done, steps in between. */
function onboardingRank(m: SortableMember, requiredSteps: number): number | null {
	if (m.pendingLogin) return null;
	if (m.onboardingStatus === 'Complete') return 1;
	if (m.onboardingStatus === 'In Progress') {
		const open = m.onboardingPending?.length;
		if (open === undefined || requiredSteps === 0) return 0.5;
		// Keep in-progress strictly between "not started" and "done".
		return Math.min(0.99, Math.max(0.01, (requiredSteps - open) / requiredSteps));
	}
	return 0;
}

function value(m: SortableMember, key: SortKey, requiredSteps: number): string | number | null {
	switch (key) {
		case 'name':
			return m.name.toLocaleLowerCase();
		case 'role':
			return m.pendingLogin ? null : ROLE_RANK[resolveRole(m.groups)];
		case 'onboarding':
			return onboardingRank(m, requiredSteps);
		case 'lastLogin': {
			const t = m.lastLogin ? Date.parse(m.lastLogin) : NaN;
			return Number.isFinite(t) ? t : null;
		}
		case 'xp':
			return m.xp;
	}
}

export function sortMembers<T extends SortableMember>(
	members: readonly T[],
	key: SortKey,
	dir: SortDir,
	requiredSteps = 0
): T[] {
	const sign = dir === 'asc' ? 1 : -1;
	return [...members].sort((a, b) => {
		const va = value(a, key, requiredSteps);
		const vb = value(b, key, requiredSteps);
		if (va === null && vb !== null) return 1;
		if (vb === null && va !== null) return -1;
		if (va !== null && vb !== null && va !== vb) {
			const cmp = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
			if (cmp !== 0) return cmp * sign;
		}
		// Ties, and two missing values, fall back to the name.
		return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
	});
}
