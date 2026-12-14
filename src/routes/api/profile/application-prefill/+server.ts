import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getApplicationPrefill } from '$lib/server/application-prefill';

/**
 * The member's application answers, mapped onto profile fields, for the
 * onboarding profile step. Empty values for anything that can't be recovered.
 *
 * `motivation` is no longer offered as the bio; it prefills "Why I joined" in
 * the profile editor instead.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Not authenticated');
	return json(await getApplicationPrefill(locals.user.email));
};
