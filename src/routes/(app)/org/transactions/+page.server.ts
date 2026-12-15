import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import {
	listTransactions,
	membersWithTransactions,
	parseFilter
} from '$lib/server/transactions/queries';

/** Every ECO and XP change, for admins. Read-only. */
export const load: PageServerLoad = async ({ locals, url }) => {
	guardPage('transactions', locals);
	const filter = parseFilter(url.searchParams);
	return {
		filter,
		members: membersWithTransactions(),
		...listTransactions(filter, url.searchParams.get('page'))
	};
};
