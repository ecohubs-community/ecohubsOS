import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import { audienceCounts, getViewer, taskDetail } from '$lib/server/tasks/queries';
import { TASK_ID } from '$lib/server/tasks/images';

/** Edit one task: its poster while nobody holds it, or a steward until it is finished. */
export const load: PageServerLoad = async ({ locals, params }) => {
	guardPage('tasks', locals);
	if (!TASK_ID.test(params.id)) error(404, 'This task does not exist.');
	const task = taskDetail(params.id, getViewer(locals.user!.id));
	if (!task) error(404, 'This task does not exist.');
	if (!task.actions.includes('edit')) error(403, 'You can no longer edit this task.');
	return {
		task: {
			id: task.id,
			title: task.title,
			descriptionMd: task.descriptionMd,
			deliverable: task.deliverable,
			size: task.size,
			whoCanTake: task.whoCanTake
		},
		sizeLocked: !(task.state === 'open' && task.assignee === null),
		audienceCounts: audienceCounts()
	};
};
