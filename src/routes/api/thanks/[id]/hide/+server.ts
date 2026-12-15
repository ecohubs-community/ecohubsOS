import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { handle } from '$lib/server/tasks/http';
import { hideThanks } from '$lib/server/thanks';

/** A steward hides a thank-you from every page. The ECO stays where it went. */
export const POST: RequestHandler = async ({ locals, params }) => {
	requireCapability('thanks.hide', locals);
	return handle(() => hideThanks(locals.user.id, params.id));
};
