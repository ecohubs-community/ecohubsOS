import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { ContactRequestError, actOnContactRequest, shownName } from '$lib/server/contact-requests';
import { appUrl, buildAcceptedEmail, sendQuietly } from '$lib/server/contact-emails';
import { isRequestAction } from '$lib/contact';
import { apiLogger } from '$lib/server/logger';

/**
 * Answer or close a request. Body: `{ action }`, one of
 *
 * - `accept`, `decline`: the receiver, on an open request
 * - `withdraw`: the requester, on an open request
 * - `revoke`: the receiver, on an accepted one ("Stop sharing"; the requester
 *   isn't told)
 *
 * Only an accept sends an email.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	requireCapability('members.view', locals);

	const body = await request.json().catch(() => null);
	if (!body || !isRequestAction(body.action)) {
		error(400, 'Say what to do: accept, decline, withdraw or revoke.');
	}

	let acted;
	try {
		acted = actOnContactRequest(params.id, locals.user.id, body.action);
	} catch (err) {
		if (err instanceof ContactRequestError) error(err.status, err.message);
		throw err;
	}
	const { request: row, requester, receiver } = acted;

	if (body.action === 'accept') {
		await sendQuietly(
			requester.email,
			buildAcceptedEmail({
				requesterName: shownName(requester),
				receiverName: shownName(receiver),
				receiverId: receiver.id,
				baseUrl: appUrl()
			}),
			{ requestId: row.id, kind: 'contact_accepted' }
		);
	}
	apiLogger.info({ requestId: row.id, action: body.action }, 'Contact request updated');

	return json({ id: row.id, status: row.status });
};
