/**
 * Profile prefills from a member's membership application.
 *
 * The one place the profile reads the application. It replaces two paths that
 * disagreed: `GET /api/profile` filled defaults from the *approved*
 * application, `/api/profile/application-prefill` from the *latest*. Now both
 * use the latest membership application (reactivation requests are not
 * applications to join and carry none of these answers).
 *
 * Prefills are offered in the editor with a "From your application" tag and
 * saved only when the member saves.
 */

import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { applications } from '$lib/server/db/schema';
import { EMPTY_PREFILL, mapApplication, type ApplicationPrefill } from '$lib/profile-options';

export async function getApplicationPrefill(email: string): Promise<ApplicationPrefill> {
	const [app] = await db
		.select({ fullName: applications.fullName, formData: applications.formData })
		.from(applications)
		.where(
			and(
				sql`lower(${applications.email}) = ${email.toLowerCase()}`,
				eq(applications.type, 'membership')
			)
		)
		.orderBy(desc(applications.submittedAt))
		.limit(1);

	if (!app) return { ...EMPTY_PREFILL };

	let formData: Record<string, unknown> = {};
	try {
		const parsed = JSON.parse(app.formData);
		if (parsed && typeof parsed === 'object') formData = parsed as Record<string, unknown>;
	} catch {
		// Malformed application data shouldn't block the profile.
	}
	return mapApplication(formData, app.fullName);
}
