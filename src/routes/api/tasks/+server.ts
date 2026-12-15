import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { checkRateLimit, TASK_CREATE_RATE_LIMIT } from '$lib/server/rateLimit';
import { materialiseTaskDeadlines } from '$lib/server/tasks/materialise';
import { getViewer, listTasks, taskTodoSources } from '$lib/server/tasks/queries';
import { createTask } from '$lib/server/tasks/service';
import { body, handle } from '$lib/server/tasks/http';

/**
 * The viewer's task board and their to-do count. `?only=attention` returns
 * just the count, which the sidebar badge asks for on every page change.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	requireCapability('task.view', locals);
	materialiseTaskDeadlines();
	const viewer = getViewer(locals.user.id);
	const attention = taskTodoSources(viewer).length;
	if (url.searchParams.get('only') === 'attention') return json({ attention });
	return json({ attention, tasks: listTasks(viewer) });
};

/** Post a task, or a task with steps (`steps: [...]`). */
export const POST: RequestHandler = async ({ locals, request }) => {
	requireCapability('task.create', locals);
	if (!checkRateLimit(TASK_CREATE_RATE_LIMIT, locals.user.id)) {
		return json(
			{ message: "You've posted a lot of tasks this hour. Try again later." },
			{ status: 429 }
		);
	}
	const raw = await body(request);
	return handle(() => createTask(locals.user.id, raw));
};
