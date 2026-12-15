import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import { materialiseTaskDeadlines } from '$lib/server/tasks/materialise';
import { getViewer, listTasks, monthBoard, viewerSummary } from '$lib/server/tasks/queries';
import { canReview } from '$lib/tasks/actions';

/** The task list: what the viewer can take, is on, can check, and what got done. */
export const load: PageServerLoad = async ({ locals }) => {
	guardPage('tasks', locals);
	const user = locals.user!;
	const now = new Date();
	materialiseTaskDeadlines(now);
	const viewer = getViewer(user.id);
	const summary = viewerSummary(viewer, user.displayName?.trim() || user.name, user.xp ?? 0);
	return {
		now: now.toISOString(),
		viewer: summary,
		// Whether a To review tab makes sense at all; each task still checks its own people.
		canReview: canReview({ creatorId: null, assigneeId: null }, viewer),
		list: listTasks(viewer),
		board: monthBoard(viewer.id, now)
	};
};
