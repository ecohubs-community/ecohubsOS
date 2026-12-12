import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';

export const load: PageServerLoad = async ({ locals }) => {
	guardPage('applications', locals);
};
