/**
 * Where proof photos live and what an upload must be. The key is always built
 * here from the task id and a name this server chose; a client never sends a
 * path.
 */

import type { ImagePolicy } from '$lib/server/image-check';
import { IMAGE_NAME } from '$lib/tasks/validation';

export const PROOF_IMAGE_POLICY: ImagePolicy = {
	types: ['webp', 'jpeg'],
	maxBytes: 1024 * 1024,
	maxSide: 1600
};

export { IMAGE_NAME };

/** Task ids are UUIDs (or importer ids of the same alphabet). */
export const TASK_ID = /^[A-Za-z0-9-]{1,64}$/;

export function proofImageKey(taskId: string, name: string): string {
	if (!IMAGE_NAME.test(name)) throw new Error(`Bad proof image name: ${name}`);
	if (!TASK_ID.test(taskId)) throw new Error(`Bad task id: ${taskId}`);
	return `tasks/${taskId}/${name}`;
}
