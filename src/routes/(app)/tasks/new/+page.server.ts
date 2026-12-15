import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import { hasCapability } from '$lib/server/membership';
import { audienceCounts, getViewer } from '$lib/server/tasks/queries';
import { canPostSteps } from '$lib/tasks/actions';

export const load: PageServerLoad = async ({ locals }) => {
	guardPage('tasks', locals);
	if (!hasCapability('task.create', locals)) {
		error(403, "Posting a task opens once you're a member.");
	}
	const viewer = getViewer(locals.user!.id);
	return { canPostSteps: canPostSteps(viewer), audienceCounts: audienceCounts() };
};
