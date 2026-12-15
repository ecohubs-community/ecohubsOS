/**
 * Small display helpers shared by the directory, profile pages, Home and the
 * contact request emails. Isomorphic.
 */

import type { Role } from '$lib/policy';

export const ROLE_LABEL: Record<Role, string> = {
	trial: 'Trial',
	member: 'Member',
	steward: 'Steward',
	admin: 'Admin'
};

/** "Mara Lindqvist" → "ML"; one name → its first two letters. */
export function initials(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return '?';
	if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
	return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Stands in for someone whose account is gone. Never shortened. */
export const FORMER_MEMBER = 'A former member';

export function firstName(name: string): string {
	if (name === FORMER_MEMBER) return name;
	return name.trim().split(/\s+/)[0] || name;
}

/** "December 13". Fixed to en-US and UTC so server and browser agree. */
export function formatDay(date: Date | string): string {
	return new Date(date).toLocaleDateString('en-US', {
		month: 'long',
		day: 'numeric',
		timeZone: 'UTC'
	});
}

/** "March 2026". */
export function formatMonthYear(date: Date | string): string {
	return new Date(date).toLocaleDateString('en-US', {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
}
