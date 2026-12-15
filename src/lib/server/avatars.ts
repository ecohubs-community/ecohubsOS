/**
 * Where avatars live and what an upload must be. Shared by the avatar routes
 * and the copy script, so all three agree on names and limits.
 *
 * Imports nothing from `$lib`, so the copy script can load it with plain Node.
 */
import type { ImagePolicy } from './image-check.ts';

/** File names the serving route accepts; also the names we write. */
export const AVATAR_FILENAME = /^[a-f0-9]{16}\.(webp|png|jpg|jpeg)$/;

/** Avatars are served from here; `user.avatar` stores this URL. */
export const AVATAR_URL_PREFIX = '/api/profile/avatar/';

export const AVATAR_POLICY: ImagePolicy = {
	types: ['webp', 'jpeg'],
	maxBytes: 2 * 1024 * 1024,
	maxSide: 1600
};

export function avatarKey(filename: string): string {
	return `avatars/${filename}`;
}

/**
 * The storage key behind a stored `user.avatar` URL, or `null` when the value
 * isn't one of ours — so a value we didn't write never turns into a delete.
 */
export function avatarKeyFromUrl(url: string | null | undefined): string | null {
	const filename = avatarFilenameFromUrl(url);
	return filename ? avatarKey(filename) : null;
}

/** The file name behind a stored `user.avatar` URL, or `null` when it isn't one of ours. */
export function avatarFilenameFromUrl(url: string | null | undefined): string | null {
	if (!url?.startsWith(AVATAR_URL_PREFIX)) return null;
	const filename = url.slice(AVATAR_URL_PREFIX.length);
	return AVATAR_FILENAME.test(filename) ? filename : null;
}
