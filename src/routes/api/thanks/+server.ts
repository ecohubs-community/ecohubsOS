import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { checkRateLimit, THANKS_RATE_LIMIT } from '$lib/server/rateLimit';
import { body, handle } from '$lib/server/tasks/http';
import { sendThanks } from '$lib/server/thanks';

/**
 * Thank a member. Body: `{ toUserId, note, eco, taskId?, key? }`. Every rule
 * and limit is checked in one transaction (see `$lib/server/thanks.ts`).
 */
export const POST: RequestHandler = async ({ locals, request }) => {
	requireCapability('eco.spend', locals);
	if (!checkRateLimit(THANKS_RATE_LIMIT, locals.user.id)) {
		return json(
			{ message: "You've sent a lot of thanks this hour. Try again later." },
			{ status: 429 }
		);
	}
	const raw = await body(request);
	return handle(() => sendThanks(locals.user.id, raw));
};
