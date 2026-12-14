import { eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { hasCapability } from '$lib/server/membership';
import { incomingOpenRequests } from '$lib/server/contact-requests';
import { roleOf } from '$lib/server/directory';
import { isContactMode, requestExpiresAt, type ContactMode } from '$lib/contact';
import type { IncomingContactRequest } from '$lib/todo';

/** Home: contact requests waiting on the member, answered inline. */
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user || !hasCapability('members.view', locals)) {
		return { contactMode: null, contactRequests: [] as IncomingContactRequest[] };
	}

	const me = await db.query.user.findFirst({
		where: eq(user.id, locals.user.id),
		columns: { contactMode: true }
	});
	const contactMode: ContactMode = isContactMode(me?.contactMode) ? me.contactMode : 'nobody';

	const contactRequests: IncomingContactRequest[] = incomingOpenRequests(locals.user.id).map(
		(r) => ({
			id: r.id,
			note: r.note,
			expiresAt: requestExpiresAt(r.createdAt).toISOString(),
			requester: {
				id: r.requester.id,
				name: r.requester.name,
				avatar: r.requester.avatar,
				meta: [roleOf(r.requester).label, r.requester.location].filter(Boolean).join(' · ')
			}
		})
	);

	return { contactMode, contactRequests };
};
