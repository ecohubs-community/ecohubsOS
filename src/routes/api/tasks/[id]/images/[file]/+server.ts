import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireCapability } from '$lib/server/membership';
import * as storage from '$lib/server/storage';
import { IMAGE_NAME, proofImageKey, TASK_ID } from '$lib/server/tasks/images';
import { proofListsImage } from '$lib/server/tasks/queries';
import { apiLogger } from '$lib/server/logger';

const log = apiLogger.child({ route: 'tasks/[id]/images/[file]' });

const TYPES = new Set(['image/webp', 'image/jpeg']);

/**
 * Serve a proof photo to members. Only names a sent-in proof lists are
 * served, so an upload nobody sent stays unreachable, and the browser never
 * reads the bucket.
 */
export const GET: RequestHandler = async ({ locals, params }) => {
	requireCapability('task.view', locals);
	if (!IMAGE_NAME.test(params.file) || !TASK_ID.test(params.id)) error(400, 'Invalid file name');
	if (!proofListsImage(params.id, params.file)) error(404, 'Photo not found');

	let object: Awaited<ReturnType<typeof storage.get>>;
	try {
		object = await storage.get(proofImageKey(params.id, params.file));
	} catch (err) {
		log.error({ err, taskId: params.id }, 'Could not read proof photo');
		error(500, 'Could not read the photo');
	}
	if (!object) error(404, 'Photo not found');

	const headers: Record<string, string> = {
		'Content-Type':
			object.contentType && TYPES.has(object.contentType)
				? object.contentType
				: 'application/octet-stream',
		'X-Content-Type-Options': 'nosniff',
		'Cache-Control': 'private, max-age=86400'
	};
	if (object.contentLength !== null) headers['Content-Length'] = String(object.contentLength);
	return new Response(object.body, { headers });
};
