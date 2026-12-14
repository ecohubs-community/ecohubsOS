import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { ContactRequestError, createContactRequest, shownName } from '$lib/server/contact-requests';
import { appUrl, buildRequestEmail, sendQuietly } from '$lib/server/contact-emails';
import { requestExpiresAt } from '$lib/contact';
import { ROLE_LABEL } from '$lib/members';
import { parseGroupsJson, resolveRole } from '$lib/policy';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { apiLogger } from '$lib/server/logger';

/**
 * Ask a member for their contact details.
 *
 * Body: `{ receiverId, note }`. The rules and limits are checked in one
 * transaction (see $lib/server/contact-requests.ts); a refusal comes back as
 * 400/403/409 with a message to show as is. The receiver is emailed; a failed
 * email does not undo the request.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireCapability('members.view', locals);

	const body = await request.json().catch(() => null);
	if (!body || typeof body.receiverId !== 'string') error(400, 'Say who the request is for.');

	let created;
	try {
		created = createContactRequest(locals.user.id, body.receiverId, body.note);
	} catch (err) {
		if (err instanceof ContactRequestError) error(err.status, err.message);
		throw err;
	}
	const { request: row, requester, receiver } = created;

	const requesterRow = await db.query.user.findFirst({
		where: eq(user.id, requester.id),
		columns: { groups: true, location: true }
	});
	const description = [
		ROLE_LABEL[resolveRole(parseGroupsJson(requesterRow?.groups))],
		requesterRow?.location?.trim()
	]
		.filter(Boolean)
		.join(', ');

	const sent = await sendQuietly(
		receiver.email,
		buildRequestEmail({
			receiverName: shownName(receiver),
			requesterName: shownName(requester),
			requesterDescription: description,
			note: row.note,
			createdAt: row.createdAt,
			baseUrl: appUrl()
		}),
		{ requestId: row.id, kind: 'contact_request' }
	);
	apiLogger.info({ requestId: row.id, emailed: sent }, 'Contact request sent');

	return json(
		{
			id: row.id,
			status: row.status,
			createdAt: row.createdAt.toISOString(),
			expiresAt: requestExpiresAt(row.createdAt).toISOString()
		},
		{ status: 201 }
	);
};
