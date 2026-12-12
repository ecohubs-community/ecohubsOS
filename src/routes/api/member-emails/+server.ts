import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAdmin } from '$lib/server/authz';
import { listPendingEmails } from '$lib/server/member-email-queue';

// GET /api/member-emails — drafts awaiting an admin's decision.
//
// Every membership message the system writes lands here first. Nothing reaches
// a member's inbox without someone reading it and pressing send.
export const GET: RequestHandler = async ({ locals }) => {
	// Admins only: these carry suspension notices and reactivation outcomes.
	requireAdmin(locals);
	const emails = await listPendingEmails();
	return json({ emails });
};
