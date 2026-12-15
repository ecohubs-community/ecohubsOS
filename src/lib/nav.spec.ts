import { describe, expect, it } from 'vitest';
import { ADMIN_NAV, MAIN_NAV, ORG_NAV, TOOLS_NAV, activeNavId, visible } from './nav';
import { resolveRole, type MemberContext } from './policy';

function ctx(groups: string[], status: MemberContext['status'] = 'active'): MemberContext {
	return { groups, status, level: 0 };
}

function ids(groups: string[]) {
	const c = ctx(groups);
	const role = resolveRole(groups);
	return {
		main: visible(MAIN_NAV, c, role).map((i) => i.id),
		tools: visible(TOOLS_NAV, c, role).map((i) => i.id),
		org: visible(ORG_NAV, c, role).map((i) => i.id),
		admin: visible(ADMIN_NAV, c, role).map((i) => i.id)
	};
}

describe('sidebar visibility', () => {
	it('shows a member the main pages and no Organization group', () => {
		const nav = ids(['EcoHubs Member']);
		expect(nav.main).toEqual(['home', 'votes', 'directory', 'applications', 'learn', 'tasks']);
		expect(nav.tools).toEqual([]);
		expect(nav.org).toEqual([]);
		expect(nav.admin).toEqual([]);
	});

	it('shows tools only to members with the matching grant', () => {
		expect(ids(['EcoHubs Member', 'EcoHubs Blog']).tools).toEqual(['blog']);
	});

	it('gives stewards the Organization pages but not the admin ones', () => {
		const nav = ids(['EcoHubs Member', 'EcoHubs Steward']);
		expect(nav.org).toEqual(['overview', 'onboarding', 'rewards']);
		expect(nav.admin).toEqual([]);
	});

	it('gives admins everything in the Organization group', () => {
		const nav = ids(['EcoHubs Member', 'EcoHubs Admin']);
		expect(nav.org).toEqual(['overview', 'onboarding', 'rewards']);
		expect(nav.admin).toEqual(['members', 'feedback', 'transactions', 'logs']);
	});
});

describe('activeNavId', () => {
	it('marks Home only on the root', () => {
		expect(activeNavId('/')).toBe('home');
		expect(activeNavId('/votes')).toBe('votes');
	});

	it('prefers the longest matching page', () => {
		expect(activeNavId('/org')).toBe('overview');
		expect(activeNavId('/org/members')).toBe('members');
		expect(activeNavId('/org/onboarding/anything')).toBe('onboarding');
	});

	it('keeps the directory and the admin members page apart', () => {
		expect(activeNavId('/members')).toBe('directory');
		expect(activeNavId('/members/u-42')).toBe('directory');
		expect(activeNavId('/org/members')).toBe('members');
	});

	it('does not match a page whose name only starts the same', () => {
		expect(activeNavId('/organic')).toBeNull();
		expect(activeNavId('/profile')).toBeNull();
	});
});
