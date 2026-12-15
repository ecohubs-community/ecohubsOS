import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import * as storage from '$lib/server/storage';
import { AVATAR_FILENAME, avatarKey } from '$lib/server/avatars';
import { apiLogger } from '$lib/server/logger';

const log = apiLogger.child({ route: 'profile/avatar/[filename]' });

/** Only these are passed through; anything else is served as opaque bytes. */
const IMAGE_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png']);

export const GET: RequestHandler = async ({ params }) => {
	const { filename } = params;

	// Hex name + extension: no path traversal, no keys outside avatars/.
	if (!AVATAR_FILENAME.test(filename)) {
		error(400, 'Invalid filename');
	}

	let object: Awaited<ReturnType<typeof storage.get>>;
	try {
		object = await storage.get(avatarKey(filename));
	} catch (err) {
		log.error({ err, filename }, 'Failed to read avatar');
		error(500, 'Failed to read avatar');
	}

	if (!object) {
		error(404, 'Avatar not found');
	}

	const headers: Record<string, string> = {
		'Content-Type':
			object.contentType && IMAGE_TYPES.has(object.contentType)
				? object.contentType
				: 'application/octet-stream',
		'X-Content-Type-Options': 'nosniff',
		// Avatar URLs are public already (the public members API lists them),
		// and every upload gets a new name, so the bytes behind one never change.
		'Cache-Control': 'public, max-age=86400, immutable'
	};
	if (object.contentLength !== null) {
		headers['Content-Length'] = String(object.contentLength);
	}

	return new Response(object.body, { headers });
};
