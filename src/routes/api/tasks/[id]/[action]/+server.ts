import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import { checkRateLimit, TASK_COMMENT_RATE_LIMIT } from '$lib/server/rateLimit';
import * as storage from '$lib/server/storage';
import * as svc from '$lib/server/tasks/service';
import { proofImageKey, TASK_ID } from '$lib/server/tasks/images';
import { body, handle } from '$lib/server/tasks/http';
import { db } from '$lib/server/db';
import { tasks } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';

type Action = (userId: string, taskId: string, raw: Record<string, unknown>) => unknown;

/**
 * One POST per action: `/api/tasks/<id>/take`, `/submit`, and so on. Each
 * calls the service, which checks `availableActions` — the same rules the
 * page draws its buttons from — so a refusal here always matches the page.
 */
const ACTIONS: Record<string, Action> = {
	take: (u, t) => svc.takeTask(u, t),
	'give-back': (u, t) => svc.giveBack(u, t),
	'request-takeover': (u, t) => svc.requestTakeover(u, t),
	keep: (u, t) => svc.keepTask(u, t),
	'hand-over': (u, t) => svc.handOver(u, t),
	approve: (u, t, raw) => svc.approveTask(u, t, raw.note),
	'request-changes': (u, t, raw) => svc.requestChanges(u, t, raw.note),
	'approve-anyway': (u, t, raw) => svc.approveAnyway(u, t, raw.note),
	release: (u, t) => svc.releaseTask(u, t),
	cancel: (u, t, raw) => svc.cancelTask(u, t, raw.reason),
	reopen: (u, t) => svc.reopenTask(u, t),
	archive: (u, t) => svc.archiveTask(u, t),
	boost: (u, t, raw) => svc.boostTask(u, t, raw.eco, raw.key)
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
	requireCapability('task.view', locals);
	const userId = locals.user.id;
	if (!TASK_ID.test(params.id)) error(404, 'This task does not exist.');
	const raw = await body(request);

	if (params.action === 'submit') {
		return handle(async () => {
			const proof = svc.parseProof(raw);
			// Storage is async, so the names are checked before the transaction:
			// each must be an object this task's upload route wrote. Only for the
			// person doing it; anyone else is refused by submitWork without a
			// storage call. That path carries no photo names, so unchecked names
			// can't be stored even if a take lands in between.
			const holder = db
				.select({ assigneeId: tasks.assigneeId })
				.from(tasks)
				.where(eq(tasks.id, params.id))
				.get();
			if (holder?.assigneeId !== userId) {
				return svc.submitWork(userId, params.id, { ...proof, images: [] });
			}
			for (const name of proof.images) {
				if (!(await storage.exists(proofImageKey(params.id, name)))) {
					throw new svc.TaskError(400, 'One of the photos could not be found. Add it again.');
				}
			}
			return svc.submitWork(userId, params.id, proof);
		});
	}

	if (params.action === 'comments') {
		if (!checkRateLimit(TASK_COMMENT_RATE_LIMIT, userId)) {
			return json(
				{ message: "You've commented a lot this hour. Try again later." },
				{ status: 429 }
			);
		}
		return handle(() => ({ id: svc.addComment(userId, params.id, raw.body) }));
	}

	const action = ACTIONS[params.action];
	if (!action) error(404, 'Not found');
	return handle(() => action(userId, params.id, raw));
};
