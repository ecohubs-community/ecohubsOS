import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAdmin } from '$lib/server/authz';
import { sweepPromotions } from '$lib/server/promotion';

// POST — promotes every active trial member whose ledger XP has reached the
// Member level. Promotion normally follows each credit, and a failed one is
// retried on the member's next request; this catches members who do not come
// back. Run once after the Offcoin import, and whenever promotions failed.
// Admin only. Safe to re-run: a promoted member is no longer a trial member.
//
// Body: { dryRun?: boolean } — dryRun lists who would be promoted, changing
// nobody's groups.
export const POST: RequestHandler = async ({ locals, request }) => {
	requireAdmin(locals);

	let dryRun = false;
	try {
		const body = await request.json();
		dryRun = body?.dryRun === true;
	} catch {
		// No body is fine — default to a real run.
	}

	const result = await sweepPromotions(dryRun);

	return json({ success: result.failed.length === 0, dryRun, ...result });
};
