import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { randomBytes } from 'crypto';
import { requireCapability } from '$lib/server/membership';
import { checkRateLimit, TASK_IMAGE_RATE_LIMIT } from '$lib/server/rateLimit';
import * as storage from '$lib/server/storage';
import { checkImage } from '$lib/server/image-check';
import { db } from '$lib/server/db';
import { tasks } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { PROOF_IMAGE_POLICY, proofImageKey, TASK_ID } from '$lib/server/tasks/images';
import { apiLogger } from '$lib/server/logger';

const log = apiLogger.child({ route: 'tasks/[id]/images' });

/**
 * Upload one proof photo for a task you hold. The type comes from the bytes,
 * never the browser's label; EXIF and XMP (which can carry where a photo was
 * taken) are refused. Returns the file name to send with the work.
 */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	requireCapability('task.take', locals);
	const userId = locals.user.id;
	if (!TASK_ID.test(params.id)) error(404, 'This task does not exist.');

	const task = db
		.select({ state: tasks.state, assigneeId: tasks.assigneeId })
		.from(tasks)
		.where(eq(tasks.id, params.id))
		.get();
	if (!task) error(404, 'This task does not exist.');
	if (task.assigneeId !== userId)
		error(403, 'Only the person doing this task can add photos to it.');
	if (!['taken', 'overdue', 'changes_requested'].includes(task.state)) {
		error(409, 'Photos can only be added while you are working on the task.');
	}
	if (!checkRateLimit(TASK_IMAGE_RATE_LIMIT, userId)) {
		error(429, "You've added a lot of photos this hour. Try again later.");
	}

	const form = await request.formData().catch(() => null);
	const file = form?.get('image');
	if (!file || !(file instanceof File)) error(400, 'No photo was sent.');

	const bytes = new Uint8Array(await file.arrayBuffer());
	const checked = checkImage(bytes, PROOF_IMAGE_POLICY);
	if (!checked.ok) error(400, checked.message);

	const name = `${randomBytes(8).toString('hex')}.${checked.extension}`;
	try {
		await storage.put(proofImageKey(params.id, name), bytes, checked.contentType);
	} catch (err) {
		log.error({ err, taskId: params.id }, 'Could not store proof photo');
		error(500, 'The photo could not be saved. Try again.');
	}
	return json({ name });
};
