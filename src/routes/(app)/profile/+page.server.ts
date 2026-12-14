import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { isStewardOrAdmin } from '$lib/server/authz';
import { getApplicationPrefill } from '$lib/server/application-prefill';
import { openRequestCount, sharingWith } from '$lib/server/contact-requests';
import { isContactMode, isListed, type ContactMode } from '$lib/contact';
import { formatDay, initials } from '$lib/members';
import { parseLanguages, parseProjects, parseStringArray } from '$lib/profile-options';

/** Profile-tab fields that can be filled in from the membership application. */
export type PrefillField =
	| 'displayName'
	| 'location'
	| 'languages'
	| 'contribution'
	| 'whyJoined'
	| 'hopingToLearn'
	| 'timePerWeek'
	| 'experienceAreas'
	| 'profileValues';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/login');

	const me = await db.query.user.findFirst({ where: eq(user.id, locals.user.id) });
	if (!me) error(404, 'User not found');

	// An empty field is offered the member's application answer, tagged, and
	// stored only when they save the tab.
	const app = await getApplicationPrefill(me.email);
	const fromApplication: PrefillField[] = [];
	function offer<T>(field: PrefillField, stored: T, prefill: T, isEmpty: (v: T) => boolean): T {
		if (!isEmpty(stored) || isEmpty(prefill)) return stored;
		fromApplication.push(field);
		return prefill;
	}
	const blank = (v: string | null) => !v;
	const none = (v: string[]) => v.length === 0;

	// Areas and the member's own tags come from one application answer, so
	// they are offered together.
	let experienceAreas = parseStringArray(me.experienceAreas);
	let experienceCustom = parseStringArray(me.experienceCustom);
	if (
		experienceAreas.length === 0 &&
		experienceCustom.length === 0 &&
		(app.experienceAreas.length > 0 || app.experienceCustom.length > 0)
	) {
		experienceAreas = app.experienceAreas;
		experienceCustom = app.experienceCustom;
		fromApplication.push('experienceAreas');
	}

	const profile = {
		// The sign-in name is the last fallback and isn't tagged: it isn't from the application.
		displayName: offer('displayName', me.displayName ?? '', app.displayName, blank) || me.name,
		bio: me.bio ?? '',
		whyJoined: offer('whyJoined', me.whyJoined ?? '', app.whyJoined, blank),
		location: offer('location', me.location ?? '', app.location, blank),
		timePerWeek: offer('timePerWeek', me.timePerWeek ?? '', app.timePerWeek ?? '', blank),
		languages: parseLanguages(offer('languages', me.languages ?? '', app.languages, blank)),
		contribution: offer('contribution', me.contribution ?? '', app.contribution, blank),
		experienceAreas,
		experienceCustom,
		hopingToLearn: offer('hopingToLearn', me.hopingToLearn ?? '', app.hopingToLearn, blank),
		profileValues: offer(
			'profileValues',
			parseStringArray(me.profileValues),
			app.profileValues,
			none
		),
		meetingSchedulingUrl: me.meetingSchedulingUrl ?? ''
	};

	const contactMode: ContactMode = isContactMode(me.contactMode) ? me.contactMode : 'nobody';

	return {
		ownId: me.id,
		accountEmail: me.email,
		avatar: me.avatar,
		initials: initials(me.displayName || me.name),
		walletAddress: me.walletAddress,
		listed: isListed(me),
		onboarded: me.onboardingCompletedAt != null,
		canSetSchedulingLink: isStewardOrAdmin(locals),
		profile,
		fromApplication,
		projects: parseProjects(me.projects),
		contact: {
			mode: contactMode,
			email: me.contactEmail ?? '',
			discordUsername: me.discordUsername ?? '',
			whatsapp: me.whatsapp ?? '',
			telegram: me.telegram ?? '',
			/** A Discord account is linked but its username isn't stored yet. */
			canFillDiscord: !!me.discordUserId && !me.discordUsername
		},
		sharing: sharingWith(me.id).map((s) => ({
			requestId: s.requestId,
			id: s.member.id,
			name: s.member.name,
			initials: initials(s.member.name),
			avatar: s.member.avatar,
			since: s.acceptedAt ? formatDay(s.acceptedAt) : null
		})),
		// Home only lists requests while the setting is 'Members who ask first'.
		openRequests: contactMode === 'request' ? openRequestCount(me.id) : 0
	};
};
