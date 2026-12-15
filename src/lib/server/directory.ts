/**
 * Reading members for the directory and profile pages.
 *
 * Everything that decides what a viewer sees happens here, on the server.
 * The directory card carries no contact values at all; the profile carries
 * them only when `canSeeContact` says so (see the profile page's load).
 */

import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { isListed, reachLabel } from '$lib/contact';
import { parseGroupsJson, resolveRole } from '$lib/policy';
import { ROLE_LABEL, initials } from '$lib/members';
import type { ThankablePerson } from '$lib/thanks';
import { areaLabel, parseLanguages, parseProjects, parseStringArray } from '$lib/profile-options';

export type MemberRow = typeof user.$inferSelect;

export function shownName(u: Pick<MemberRow, 'displayName' | 'name'>): string {
	return u.displayName?.trim() || u.name;
}

export function roleOf(u: Pick<MemberRow, 'groups'>) {
	const role = resolveRole(parseGroupsJson(u.groups));
	return { role, label: ROLE_LABEL[role] };
}

/** Area labels, then the member's own tags. */
export function experienceTags(
	u: Pick<MemberRow, 'experienceAreas' | 'experienceCustom'>
): string[] {
	const fixed = parseStringArray(u.experienceAreas)
		.map(areaLabel)
		.filter((l): l is string => !!l);
	// A member's own tag can repeat an area's label; show it once (the tags are keyed).
	const seen = new Set<string>();
	return [...fixed, ...parseStringArray(u.experienceCustom)].filter((tag) => {
		const key = tag.toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** One short line for the card: what they'd contribute, else the start of the bio. */
function cardLine(u: MemberRow): string {
	const text = (u.contribution?.trim() || u.bio?.trim() || '').replace(/\s+/g, ' ');
	if (text.length <= 140) return text;
	return text.slice(0, 137).replace(/\s+\S*$/, '') + '…';
}

export interface DirectoryCard {
	id: string;
	name: string;
	initials: string;
	avatar: string | null;
	role: string;
	roleLabel: string;
	location: string;
	languages: string[];
	line: string;
	tags: string[];
	/** How the member can be reached, as words. Never the details. */
	reach: string;
	/** Lowercased text the search runs over. */
	search: string;
}

/** Listed members, by name. */
export async function listDirectory(): Promise<DirectoryCard[]> {
	const rows = await db
		.select()
		.from(user)
		.where(and(eq(user.membershipStatus, 'active'), isNotNull(user.onboardingCompletedAt)));

	return rows
		.filter(isListed)
		.map((u) => {
			const name = shownName(u);
			const { role, label } = roleOf(u);
			const languages = parseLanguages(u.languages);
			const tags = experienceTags(u);
			const projects = parseProjects(u.projects);
			const location = u.location?.trim() ?? '';
			return {
				id: u.id,
				name,
				initials: initials(name),
				avatar: u.avatar,
				role,
				roleLabel: label,
				location,
				languages,
				line: cardLine(u),
				tags,
				reach: reachLabel(u.contactMode),
				search: [
					name,
					label,
					location,
					...languages,
					...tags,
					...projects.flatMap((p) => [p.title, p.description])
				]
					.join(' ')
					.toLowerCase()
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Everyone in the directory but one, for picking who to thank. */
export async function thankablePeople(exceptId: string): Promise<ThankablePerson[]> {
	return (await listDirectory())
		.filter((m) => m.id !== exceptId)
		.map((m) => ({
			id: m.id,
			name: m.name,
			description: [m.roleLabel, m.location].filter(Boolean).join(' · ')
		}));
}

export async function findMember(id: string): Promise<MemberRow | undefined> {
	return db.query.user.findFirst({ where: eq(user.id, id) });
}
