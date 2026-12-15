import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { materialiseTaskDeadlines } from '$lib/server/tasks/materialise';
import { getViewer, taskDetail } from '$lib/server/tasks/queries';
import { editTask } from '$lib/server/tasks/service';
import { body, handle } from '$lib/server/tasks/http';

export const GET: RequestHandler = async ({ locals, params }) => {
	requireCapability('task.view', locals);
	materialiseTaskDeadlines();
	const detail = taskDetail(params.id, getViewer(locals.user.id));
	if (!detail) error(404, 'This task does not exist.');
	return json(detail);
};

/** Edit title, description, Done when, size or audience. */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	requireCapability('task.view', locals);
	const raw = await body(request);
	return handle(() => editTask(locals.user.id, params.id, raw));
};
