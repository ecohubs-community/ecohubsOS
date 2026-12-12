import { error, redirect } from '@sveltejs/kit';
import { ADMIN_NAV, ALL_NAV, canSee } from '$lib/nav';
import { currentRole, getMemberContext } from '$lib/server/membership';

/**
 * Turn away a visitor who may not see a page, using the same rule the sidebar
 * uses to decide whether to show its link (`$lib/nav`). Call it first in the
 * page's `load`.
 *
 * The 403 message is what the error page shows, so it is written for the
 * person reading it.
 */
export function guardPage(id: string, locals: App.Locals): void {
	const item = ALL_NAV.find((i) => i.id === id);
	if (!item) throw new Error(`guardPage: no nav item "${id}"`);
	if (!locals.user) redirect(303, '/login');

	if (!canSee(item, getMemberContext(locals), currentRole(locals))) {
		const forAdmins = ADMIN_NAV.includes(item);
		const forOrg = item.href.startsWith('/org');
		error(
			403,
			forAdmins
				? 'This page is part of the EcoHubs Organization, for admins.'
				: forOrg
					? 'This page is part of the EcoHubs Organization, for stewards and admins.'
					: `You don't have access to ${item.label} yet.`
		);
	}
}
