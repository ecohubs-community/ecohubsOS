import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { randomBytes } from 'crypto';
import * as storage from '$lib/server/storage';
import { checkImage } from '$lib/server/image-check';
import { AVATAR_POLICY, AVATAR_URL_PREFIX, avatarKey, avatarKeyFromUrl } from '$lib/server/avatars';
import { apiLogger } from '$lib/server/logger';

const log = apiLogger.child({ route: 'profile/avatar' });

async function currentKey(userId: string): Promise<string | null> {
	const row = await db.query.user.findFirst({
		where: eq(user.id, userId),
		columns: { avatar: true }
	});
	return avatarKeyFromUrl(row?.avatar);
}

/** Best effort: an orphaned object costs a few KB, a failed request costs more. */
async function deleteQuietly(key: string | null) {
	if (!key) return;
	try {
		await storage.delete(key);
	} catch (err) {
		log.warn({ err, key }, 'Could not delete avatar object');
	}
}

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		error(401, 'Unauthorized');
	}
	const userId = locals.user.id;

	// A body that isn't multipart makes formData() throw; that's the caller's
	// mistake, not ours.
	const formData = await request.formData().catch(() => null);
	const file = formData?.get('avatar');

	if (!file || !(file instanceof File)) {
		error(400, 'No avatar file provided');
	}

	// The declared type and name are the browser's word; only the bytes count.
	const bytes = new Uint8Array(await file.arrayBuffer());
	const checked = checkImage(bytes, AVATAR_POLICY);
	if (!checked.ok) {
		error(400, checked.message);
	}

	const filename = `${randomBytes(8).toString('hex')}.${checked.extension}`;
	const newKey = avatarKey(filename);
	let stored = false;
	try {
		const oldKey = await currentKey(userId);

		// Store first, point the member at it, and only then drop the old one:
		// a failure anywhere before the last step leaves the old avatar working.
		await storage.put(newKey, bytes, checked.contentType);
		stored = true;

		const avatarUrl = `${AVATAR_URL_PREFIX}${filename}`;
		await db
			.update(user)
			.set({ avatar: avatarUrl, updatedAt: new Date() })
			.where(eq(user.id, userId));

		await deleteQuietly(oldKey);

		return json({ success: true, avatarUrl });
	} catch (err) {
		log.error({ err, userId }, 'Error uploading avatar');
		// Stored but never pointed at: nobody can reach it, so don't keep it.
		if (stored) await deleteQuietly(newKey);
		error(500, 'Failed to upload avatar');
	}
};

export const DELETE: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		error(401, 'Unauthorized');
	}
	const userId = locals.user.id;

	try {
		const oldKey = await currentKey(userId);

		await db.update(user).set({ avatar: null, updatedAt: new Date() }).where(eq(user.id, userId));

		await deleteQuietly(oldKey);

		return json({ success: true });
	} catch (err) {
		log.error({ err, userId }, 'Error deleting avatar');
		error(500, 'Failed to delete avatar');
	}
};
