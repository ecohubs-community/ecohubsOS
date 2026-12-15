import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import { materialiseTaskDeadlines } from '$lib/server/tasks/materialise';
import { getViewer, taskDetail, viewerSummary } from '$lib/server/tasks/queries';
import { givingLimits } from '$lib/server/thanks';
import { TASK_ID } from '$lib/server/tasks/images';

/** One task: what it asks, what was sent in, and the one box of what the viewer can do. */
export const load: PageServerLoad = async ({ locals, params }) => {
	guardPage('tasks', locals);
	const user = locals.user!;
	if (!TASK_ID.test(params.id)) error(404, 'This task does not exist.');
	const now = new Date();
	materialiseTaskDeadlines(now);
	const viewer = getViewer(user.id);
	const task = taskDetail(params.id, viewer);
	if (!task) error(404, 'This task does not exist.');
	return {
		now: now.toISOString(),
		viewer: viewerSummary(viewer, user.displayName?.trim() || user.name, user.xp ?? 0),
		giving: givingLimits(user.id, now),
		task
	};
};
