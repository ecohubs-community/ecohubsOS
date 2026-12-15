/**
 * Route helpers: turn a service refusal into a SvelteKit error with its
 * member-facing message, and read JSON bodies without trusting them.
 */

import { error, json } from '@sveltejs/kit';
import { TaskError } from '$lib/server/tasks/service';
import { apiLogger } from '$lib/server/logger';

/** Run a service call; a `TaskError` becomes a response with its status and message. */
export async function handle<T>(run: () => T | Promise<T>): Promise<Response> {
	try {
		const result = await run();
		return json(result ?? { ok: true });
	} catch (err) {
		if (err instanceof TaskError) {
			return json({ message: err.message, fields: err.fields }, { status: err.status });
		}
		apiLogger.error({ err }, 'Task action failed');
		error(500, 'Something went wrong. Nothing was changed. Try again.');
	}
}

/** The request's JSON object, or an empty one. */
export async function body(request: Request): Promise<Record<string, unknown>> {
	const parsed = await request.json().catch(() => null);
	return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: {};
}
