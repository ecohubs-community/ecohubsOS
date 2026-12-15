import { error } from '@sveltejs/kit';
import { toBalances } from '$lib/utils/balances.utils';
import type { PageServerLoad } from './$types';
import { guardPage } from '$lib/server/pages';
import {
	experienceTags,
	findMember,
	roleOf,
	shownName,
	type MemberRow
} from '$lib/server/directory';
import { viewerRequestState } from '$lib/server/contact-requests';
import { hasCapability } from '$lib/server/membership';
import { givingLimits, thanksReceivedBy } from '$lib/server/thanks';
import { askState, canSeeContact, isListed, requestExpiresAt } from '$lib/contact';
import { firstName, formatMonthYear, initials } from '$lib/members';
import { parseLanguages, parseProjects, parseStringArray, timeLabel } from '$lib/profile-options';

/** Same message for unknown, unlisted, standby and exited, so the page can't be used to tell them apart. */
const NOT_LISTED = "This profile isn't available.";

export interface Channel {
	kind: 'email' | 'discord' | 'whatsapp' | 'telegram';
	label: string;
	value: string;
	/** Absent for Discord, which is shown as a username to copy. */
	href?: string;
	action: string;
}

/**
 * The owner's contact channels, built from stored values that were validated
 * on the way in. Only ever called once `canSeeContact` allowed it.
 */
function channels(owner: MemberRow): Channel[] {
	const out: Channel[] = [];
	const email = owner.contactEmail?.trim() || owner.email;
	out.push({
		kind: 'email',
		label: 'Email',
		value: email,
		href: `mailto:${email}`,
		action: 'Write an email'
	});
	if (owner.discordUsername) {
		out.push({
			kind: 'discord',
			label: 'Discord',
			value: owner.discordUsername,
			action: 'Copy username'
		});
	}
	if (owner.whatsapp) {
		out.push({
			kind: 'whatsapp',
			label: 'WhatsApp',
			value: owner.whatsapp,
			href: `https://wa.me/${owner.whatsapp.replace(/\D/g, '')}`,
			action: 'Open WhatsApp'
		});
	}
	if (owner.telegram) {
		out.push({
			kind: 'telegram',
			label: 'Telegram',
			value: `@${owner.telegram}`,
			href: `https://t.me/${encodeURIComponent(owner.telegram)}`,
			action: 'Open Telegram'
		});
	}
	return out;
}

/** "https://example.org/a/" → "example.org/a" for the link text. */
function linkText(url: string): string {
	return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

export const load: PageServerLoad = async ({ params, locals }) => {
	guardPage('directory', locals);
	const viewer = locals.user!;

	const owner = await findMember(params.id);
	const isSelf = owner?.id === viewer.id;
	if (!owner || (!isListed(owner) && !isSelf)) error(404, NOT_LISTED);

	const name = shownName(owner);
	const { role, label } = roleOf(owner);
	const request = isSelf ? null : viewerRequestState(viewer.id, owner.id);
	const viewerListed = isListed(viewer);
	const seesDetails = canSeeContact(
		{ id: viewer.id, listed: viewerListed },
		{ id: owner.id, contactMode: owner.contactMode, listed: isListed(owner) },
		{ accepted: !!request?.accepted }
	);

	// What the contact panel shows. Details are only computed, and so only
	// sent, when the viewer may see them.
	let contact:
		| { kind: 'details'; channels: Channel[]; acceptedAt: string | null }
		| {
				kind: 'request';
				state: ReturnType<typeof askState>;
				openRequest: { id: string; createdAt: string; expiresAt: string } | null;
		  }
		| { kind: 'none' };
	if (seesDetails && owner.contactMode !== 'nobody') {
		contact = {
			kind: 'details',
			channels: channels(owner),
			acceptedAt:
				!isSelf && owner.contactMode === 'request'
					? (request?.accepted?.answeredAt?.toISOString() ?? null)
					: null
		};
	} else if (owner.contactMode === 'request' && !isSelf) {
		contact = {
			kind: 'request',
			state: askState({
				hasOpen: !!request?.open,
				sentToOwner: request?.sentToOwner ?? 0,
				sentLastDay: request?.sentLastDay ?? 0
			}),
			openRequest: request?.open
				? {
						id: request.open.id,
						createdAt: request.open.createdAt.toISOString(),
						expiresAt: requestExpiresAt(request.open.createdAt).toISOString()
					}
				: null
		};
	} else {
		contact = { kind: 'none' };
	}

	const now = new Date();
	return {
		isSelf,
		now: now.toISOString(),
		thanks: thanksReceivedBy(owner.id),
		canHideThanks: hasCapability('thanks.hide', locals),
		// Null when the viewer can't thank this person.
		giving: !isSelf && hasCapability('eco.spend', locals) ? givingLimits(viewer.id, now) : null,
		contactMode: isSelf ? owner.contactMode : null,
		profile: {
			id: owner.id,
			name,
			first: firstName(name),
			initials: initials(name),
			avatar: owner.avatar,
			role,
			roleLabel: label,
			since: formatMonthYear(owner.createdAt),
			location: owner.location?.trim() ?? '',
			languages: parseLanguages(owner.languages),
			time: timeLabel(owner.timePerWeek),
			bio: owner.bio ?? '',
			whyJoined: owner.whyJoined ?? '',
			contribution: owner.contribution ?? '',
			tags: experienceTags(owner),
			projects: parseProjects(owner.projects).map((p) => ({
				...p,
				linkText: p.url ? linkText(p.url) : ''
			})),
			hopingToLearn: owner.hopingToLearn ?? '',
			values: parseStringArray(owner.profileValues)
		},
		// Every member has ledger balances, starting at zero.
		points: toBalances(owner),
		contact
	};
};
