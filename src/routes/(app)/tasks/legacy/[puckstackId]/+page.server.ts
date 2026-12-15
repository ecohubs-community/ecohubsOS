import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import { db } from '$lib/server/db';
import { taskGroups, tasks } from '$lib/server/db/schema';
import { and, asc, eq } from 'drizzle-orm';

/**
 * Old Puckstack links: a task id lands on its task, a quest id on step 1 of
 * the imported task with steps.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
	guardPage('tasks', locals);
	const id = params.puckstackId;

	const task = db.select({ id: tasks.id }).from(tasks).where(eq(tasks.legacyPuckstackId, id)).get();
	if (task) redirect(307, `/tasks/${task.id}`);

	const group = db
		.select({ id: taskGroups.id })
		.from(taskGroups)
		.where(eq(taskGroups.legacyPuckstackId, id))
		.get();
	if (group) {
		const first = db
			.select({ id: tasks.id })
			.from(tasks)
			.where(and(eq(tasks.groupId, group.id)))
			.orderBy(asc(tasks.stepIndex))
			.limit(1)
			.get();
		if (first) redirect(307, `/tasks/${first.id}`);
	}
	error(404, 'This task was not moved over from Puckstack.');
};
