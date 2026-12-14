import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { isStewardOrAdmin } from '$lib/server/authz';
import { FieldError, buildProfileUpdate } from '$lib/server/profile-fields';
import { apiLogger } from '$lib/server/logger';

/**
 * The member's stored profile fields that onboarding edits. Application
 * prefills come from `/api/profile/application-prefill`; the profile editor
 * loads everything in its own `+page.server.ts`.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');

	const dbUser = await db.query.user.findFirst({ where: eq(user.id, locals.user.id) });
	if (!dbUser) error(404, 'User not found');

	return json({
		displayName: dbUser.displayName ?? '',
		avatar: dbUser.avatar ?? null,
		bio: dbUser.bio ?? '',
		languages: dbUser.languages ?? '',
		location: dbUser.location ?? '',
		contribution: dbUser.contribution ?? '',
		showOnWebsite: dbUser.showOnWebsite ?? true,
		// Steward/admin-only field; harmless to return for others (UI hides it).
		meetingSchedulingUrl: dbUser.meetingSchedulingUrl ?? ''
	});
};

/** Update any of the fields in `PROFILE_FIELDS`; each is validated there. */
export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Unauthorized');

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, 'Send the fields to update as JSON.');
	}

	let updates;
	try {
		updates = buildProfileUpdate(body, {
			isStewardOrAdmin: isStewardOrAdmin(locals),
			accountEmail: locals.user.email
		});
	} catch (err) {
		if (err instanceof FieldError) error(400, err.message);
		throw err;
	}

	try {
		await db
			.update(user)
			.set({ ...updates, updatedAt: new Date() })
			.where(eq(user.id, locals.user.id));
	} catch (err) {
		apiLogger.error({ err, userId: locals.user.id }, 'Failed to update profile');
		error(500, 'Failed to update profile');
	}
	return json({ success: true });
};
