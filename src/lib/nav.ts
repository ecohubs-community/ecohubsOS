import {
	allowed,
	type Capability,
	type MemberContext,
	type Role,
	isAtLeastRole
} from '$lib/policy';

/**
 * Every page in ecohubsOS, as the sidebar lists it.
 *
 * This replaced the desktop's app registry (`data.ts`): each former "app" is now
 * a page with its own URL. Who sees a link is decided here with the same
 * capabilities the server checks, so a link is never shown for a page that
 * would refuse the visitor.
 */
export interface NavItem {
	id: string;
	label: string;
	href: string;
	/** Opens another site in a new tab. */
	external?: boolean;
	/** Capability the visitor needs to see the link (see `$lib/policy`). */
	requires?: Capability;
	/** Lowest role that sees the link. */
	minRole?: Role;
}

export const PUCKSTACK_URL = 'https://puckstack.xyz/ecohubs';
export const NEWSLETTER_URL = 'https://newsletter.ecohubs.community';
export const PUBLIC_SITE_URL = 'https://ecohubs.community';

/** Pages every member has. */
export const MAIN_NAV: NavItem[] = [
	{ id: 'home', label: 'Home', href: '/' },
	{ id: 'votes', label: 'Votes', href: '/votes', requires: 'voting.view' },
	{ id: 'directory', label: 'Members', href: '/members', requires: 'members.view' },
	{ id: 'applications', label: 'Applications', href: '/applications' },
	{ id: 'learn', label: 'Learn', href: '/learn' },
	{ id: 'tasks', label: 'Tasks', href: '/tasks', requires: 'task.view' }
];

/** Tools a member has been given access to on request. */
export const TOOLS_NAV: NavItem[] = [
	{ id: 'blog', label: 'Blog', href: '/blog', requires: 'blog.write' },
	{
		id: 'newsletter',
		label: 'Newsletter',
		href: NEWSLETTER_URL,
		external: true,
		requires: 'newsletter.write'
	}
];

/** The EcoHubs Organization: stewards and admins. */
export const ORG_NAV: NavItem[] = [
	{ id: 'overview', label: 'Overview', href: '/org', minRole: 'steward' },
	{
		id: 'onboarding',
		label: 'Member onboarding',
		href: '/org/onboarding',
		requires: 'onboarding.manage'
	},
	{ id: 'rewards', label: 'Grant rewards', href: '/org/rewards', requires: 'rewards.grant' }
];

/** Admins only, shown under the Organization group. */
export const ADMIN_NAV: NavItem[] = [
	{ id: 'members', label: 'Manage members', href: '/org/members', requires: 'admin.apps' },
	{ id: 'feedback', label: 'Feedback inbox', href: '/org/feedback', requires: 'admin.apps' },
	{
		id: 'transactions',
		label: 'Transactions',
		href: '/org/transactions',
		requires: 'admin.apps'
	},
	{ id: 'logs', label: 'System logs', href: '/org/logs', requires: 'admin.apps' }
];

/** Every page item, for looking one up by id. */
export const ALL_NAV: NavItem[] = [...MAIN_NAV, ...TOOLS_NAV, ...ORG_NAV, ...ADMIN_NAV];

export function canSee(item: NavItem, ctx: MemberContext, role: Role): boolean {
	if (item.minRole && !isAtLeastRole(role, item.minRole)) return false;
	if (item.requires && !allowed(item.requires, ctx)) return false;
	return true;
}

export function visible(items: NavItem[], ctx: MemberContext, role: Role): NavItem[] {
	return items.filter((item) => canSee(item, ctx, role));
}

/**
 * Which sidebar entry a path belongs to. The longest matching href wins, so
 * `/org/members` marks Members and not Overview.
 */
export function activeNavId(pathname: string): string | null {
	const match = ALL_NAV.filter((i) => !i.external)
		.filter((i) =>
			i.href === '/' ? pathname === '/' : pathname === i.href || pathname.startsWith(i.href + '/')
		)
		.sort((a, b) => b.href.length - a.href.length)[0];
	return match?.id ?? null;
}
