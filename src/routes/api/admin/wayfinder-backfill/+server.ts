import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAdmin } from '$lib/server/authz';
import { backfillWayfinderRewards } from '$lib/server/wayfinder-backfill';

// POST — pays every unpaid Wayfinder watch once: the welcome video for members
// who watched it before rewards existed, and every watch of members the
// Offcoin era could not pay. Run once at cutover, right after the deploy.
// Admin only. Safe to re-run: the claim on each watch row and the ledger's
// source index mean a second run pays nobody.
//
// Body: { dryRun?: boolean } — dryRun reports what would move without writing.
//
// **Run the dry run first.** This moves real tokens into real balances, and XP
// decides when a trial member becomes a full one — so `recipients`, `totalEco`
// and `totalXp` are the last chance to check who is about to be paid and how
// much, while it is still reversible by simply not running it.
//
// `stuckClaims` lists Offcoin-era payouts that died between claiming and
// settling. They are reported, never retried: only Offcoin's records say
// whether the money actually moved, and re-running one that did would pay
// twice. Each needs a human to check and settle the row.
export const POST: RequestHandler = async ({ locals, request }) => {
	requireAdmin(locals);

	let dryRun = false;
	try {
		const body = await request.json();
		dryRun = body?.dryRun === true;
	} catch {
		// No body is fine — default to a real run.
	}

	const result = await backfillWayfinderRewards(locals.user!.id, dryRun);

	return json({ success: result.failed.length === 0, dryRun, ...result });
};
