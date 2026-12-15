import type { RequestHandler } from './$types';
import { requireAdmin } from '$lib/server/authz';
import { toCsv } from '$lib/server/csv';
import { requireCapability } from '$lib/server/membership';
import { allTransactions, parseFilter } from '$lib/server/transactions/queries';
import { KIND_LABEL } from '$lib/transactions';

const HEADER = [
	'Date (UTC)',
	'Member',
	'Member ID',
	'ECO',
	'XP',
	'Type',
	'Reason',
	'Caused by',
	'Transaction ID'
];

/** The transactions of the current filter as a CSV file, all pages. */
export const GET: RequestHandler = async ({ locals, url }) => {
	requireAdmin(locals);
	// The page also needs an active membership; without this an admin on standby
	// would be refused the page and still get the file.
	requireCapability('admin.apps', locals);

	const rows = allTransactions(parseFilter(url.searchParams)).map((t) => [
		t.at.slice(0, 19).replace('T', ' '),
		t.member.name,
		t.member.id,
		t.eco,
		t.xp,
		KIND_LABEL[t.kind],
		t.reason,
		t.actor,
		t.id
	]);
	const today = new Date().toISOString().slice(0, 10);

	return new Response(toCsv(HEADER, rows), {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="transactions-${today}.csv"`,
			'Cache-Control': 'private, no-store'
		}
	});
};
