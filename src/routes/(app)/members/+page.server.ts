import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import { listDirectory } from '$lib/server/directory';

export const load: PageServerLoad = async ({ locals }) => {
	guardPage('directory', locals);
	return { members: await listDirectory(), viewerId: locals.user!.id };
};
