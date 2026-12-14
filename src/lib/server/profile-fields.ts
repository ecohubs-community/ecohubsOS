/**
 * What `PATCH /api/profile` accepts, field by field.
 *
 * One table instead of a validate-and-sanitize block per field. Each entry names
 * the column it writes and a validator that either returns the value to store
 * or throws a {@link FieldError} with a message the editor shows as is.
 *
 * Fields a caller may not set (the buddy-call link for non-stewards) are
 * skipped silently, as before, so the API can't be used to write them.
 */

import type { user } from '$lib/server/db/schema';
import { isValidEmail, MAX_LENGTHS } from '$lib/server/validation';
import { isContactMode } from '$lib/contact';
import {
	PROFILE_LIMITS,
	isExperienceArea,
	isProfileValue,
	isTimeOption,
	joinLanguages,
	parseLanguages,
	type Project
} from '$lib/profile-options';

export class FieldError extends Error {}

export interface FieldContext {
	isStewardOrAdmin: boolean;
	/** The account email; a contact email equal to it is stored as NULL. */
	accountEmail: string;
}

type Column = keyof typeof user.$inferInsert;
type StoredValue = string | boolean | null;

interface FieldSpec {
	column: Column;
	validate: (value: unknown, ctx: FieldContext) => StoredValue;
	/** Whether this caller may write the field at all. Default: everyone. */
	allowed?: (ctx: FieldContext) => boolean;
}

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

/** Optional free text: trimmed, empty becomes NULL, too long is refused. */
function text(label: string, max: number) {
	return (value: unknown): string | null => {
		if (value === null || value === undefined) return null;
		if (typeof value !== 'string') throw new FieldError(`${label} must be text.`);
		const v = value.trim();
		if (!v) return null;
		if (v.length > max) throw new FieldError(`${label} can be at most ${max} characters.`);
		return v;
	};
}

function oneOf(label: string, isValid: (v: unknown) => boolean) {
	return (value: unknown): string | null => {
		if (value === null || value === undefined || value === '') return null;
		if (!isValid(value)) throw new FieldError(`${label} isn't one of the options.`);
		return value as string;
	};
}

function list(value: unknown, label: string): unknown[] {
	if (value === null || value === undefined) return [];
	if (!Array.isArray(value)) throw new FieldError(`${label} must be a list.`);
	return value;
}

/** A JSON list of fixed options, de-duplicated, at most `max`. */
function optionList(label: string, isValid: (v: unknown) => boolean, max: number) {
	return (value: unknown): string | null => {
		const items = list(value, label);
		const out: string[] = [];
		for (const item of items) {
			if (!isValid(item))
				throw new FieldError(`${label}: "${String(item)}" isn't one of the options.`);
			if (!out.includes(item as string)) out.push(item as string);
		}
		if (out.length > max) throw new FieldError(`${label}: choose at most ${max}.`);
		return out.length ? JSON.stringify(out) : null;
	};
}

/** The member's own short tags. */
function tagList(label: string, maxCount: number, maxLength: number) {
	return (value: unknown): string | null => {
		const items = list(value, label);
		const out: string[] = [];
		for (const item of items) {
			if (typeof item !== 'string') throw new FieldError(`${label} must be text.`);
			const tag = item.trim();
			if (!tag) continue;
			if (tag.length > maxLength)
				throw new FieldError(`${label}: each can be at most ${maxLength} characters.`);
			if (out.some((t) => t.toLowerCase() === tag.toLowerCase())) continue;
			out.push(tag);
			// Stop at the first tag over the limit rather than scanning a huge list.
			if (out.length > maxCount) throw new FieldError(`${label}: at most ${maxCount}.`);
		}
		return out.length ? JSON.stringify(out) : null;
	};
}

/** An http(s) URL, or NULL. */
export function httpUrl(label: string, max: number) {
	return (value: unknown): string | null => {
		const v = text(label, max)(value);
		if (!v) return null;
		let parsed: URL;
		try {
			parsed = new URL(v);
		} catch {
			throw new FieldError(`${label} must be a full web address, starting with https://.`);
		}
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			throw new FieldError(`${label} must start with http:// or https://.`);
		}
		return v;
	};
}

/** Comma-separated text or a list of tags; stored as "A, B, C". */
function languages(value: unknown): string | null {
	let tags: string[];
	if (value === null || value === undefined) return null;
	if (typeof value === 'string') tags = parseLanguages(value);
	else if (Array.isArray(value)) {
		if (!value.every((v) => typeof v === 'string')) throw new FieldError('Languages must be text.');
		tags = parseLanguages(value.join(','));
	} else throw new FieldError('Languages must be text.');
	if (tags.some((t) => t.length > PROFILE_LIMITS.languageTag))
		throw new FieldError(`Each language can be at most ${PROFILE_LIMITS.languageTag} characters.`);
	const joined = joinLanguages(tags);
	if (joined.length > PROFILE_LIMITS.languages)
		throw new FieldError(`Languages can be at most ${PROFILE_LIMITS.languages} characters in all.`);
	return joined || null;
}

function projects(value: unknown): string | null {
	const items = list(value, 'Projects');
	const out: Project[] = [];
	const title = text('Project title', PROFILE_LIMITS.projectTitle);
	const description = text('Project description', PROFILE_LIMITS.projectDescription);
	const url = httpUrl('Project link', PROFILE_LIMITS.projectUrl);
	for (const raw of items) {
		if (!raw || typeof raw !== 'object') throw new FieldError('Each project needs a title.');
		const p = raw as Record<string, unknown>;
		const t = title(p.title);
		const d = description(p.description);
		const u = url(p.url);
		// A card left completely empty is dropped rather than refused.
		if (!t && !d && !u) continue;
		if (!t) throw new FieldError('Each project needs a title.');
		out.push({ title: t, description: d ?? '', url: u ?? '' });
		if (out.length > PROFILE_LIMITS.projects)
			throw new FieldError(`A profile shows at most ${PROFILE_LIMITS.projects} projects.`);
	}
	return out.length ? JSON.stringify(out) : null;
}

function contactMode(value: unknown): string {
	if (!isContactMode(value)) throw new FieldError('Choose who can see your contact details.');
	return value;
}

function contactEmail(value: unknown, ctx: FieldContext): string | null {
	const v = text('Email', MAX_LENGTHS.email)(value);
	if (!v) return null;
	if (!isValidEmail(v)) throw new FieldError("That email address doesn't look right.");
	// Same as the account email: store NULL, so it follows the account if that changes.
	if (v.toLowerCase() === ctx.accountEmail.toLowerCase()) return null;
	return v;
}

/**
 * Discord's username rules: 2–32 characters, lowercase letters, digits, `_` and
 * `.`, never two periods in a row. Input is lowercased and a leading @ dropped.
 */
export function discordUsername(value: unknown): string | null {
	const v = text('Discord username', 40)(value);
	if (!v) return null;
	const name = v.replace(/^@/, '').toLowerCase();
	if (!/^[a-z0-9_.]{2,32}$/.test(name) || name.includes('..')) {
		throw new FieldError(
			'A Discord username has 2–32 characters: lowercase letters, numbers, _ and . (not two in a row).'
		);
	}
	return name;
}

/**
 * A username from Discord's API in the form we store, or null. Accounts that
 * still carry a legacy `name#1234` discriminator don't fit the current rules
 * and are skipped; the member can type theirs in.
 */
export function storableDiscordUsername(raw: unknown): string | null {
	try {
		return discordUsername(raw);
	} catch {
		return null;
	}
}

/** Digits with an optional leading +, 8–15 digits. Spaces, dashes and brackets are dropped. */
export function whatsapp(value: unknown): string | null {
	const v = text('WhatsApp', 40)(value);
	if (!v) return null;
	const compact = v.replace(/[\s\-().]/g, '');
	if (!/^\+?\d{8,15}$/.test(compact)) {
		throw new FieldError('Enter the WhatsApp number with its country code, e.g. +34 600 000 000.');
	}
	return compact;
}

/** 5–32 letters, digits or underscores. A leading @ is dropped. */
export function telegram(value: unknown): string | null {
	const v = text('Telegram', 40)(value);
	if (!v) return null;
	const name = v.replace(/^@/, '');
	if (!/^[A-Za-z0-9_]{5,32}$/.test(name)) {
		throw new FieldError('A Telegram username has 5–32 letters, numbers or underscores.');
	}
	return name;
}

function boolean(label: string) {
	return (value: unknown): boolean => {
		if (typeof value !== 'boolean') throw new FieldError(`${label} must be true or false.`);
		return value;
	};
}

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

export const PROFILE_FIELDS: Record<string, FieldSpec> = {
	// Profile tab
	displayName: { column: 'displayName', validate: text('Name', PROFILE_LIMITS.displayName) },
	bio: { column: 'bio', validate: text('Bio', MAX_LENGTHS.bio) },
	whyJoined: {
		column: 'whyJoined',
		validate: text('Why you joined', PROFILE_LIMITS.whyJoined)
	},
	location: { column: 'location', validate: text('Location', PROFILE_LIMITS.location) },
	timePerWeek: { column: 'timePerWeek', validate: oneOf('Time per week', isTimeOption) },
	languages: { column: 'languages', validate: languages },
	contribution: {
		column: 'contribution',
		validate: text('What you would like to contribute', PROFILE_LIMITS.contribution)
	},
	experienceAreas: {
		column: 'experienceAreas',
		validate: optionList('Areas of experience', isExperienceArea, Number.MAX_SAFE_INTEGER)
	},
	experienceCustom: {
		column: 'experienceCustom',
		validate: tagList('Your own areas', PROFILE_LIMITS.customTags, PROFILE_LIMITS.customTagLength)
	},
	hopingToLearn: {
		column: 'hopingToLearn',
		validate: text('What you hope to learn', PROFILE_LIMITS.hopingToLearn)
	},
	profileValues: {
		column: 'profileValues',
		validate: optionList('Values', isProfileValue, PROFILE_LIMITS.values)
	},
	showOnWebsite: { column: 'showOnWebsite', validate: boolean('showOnWebsite') },
	meetingSchedulingUrl: {
		column: 'meetingSchedulingUrl',
		validate: httpUrl('Scheduling link', 500),
		allowed: (ctx) => ctx.isStewardOrAdmin
	},

	// Projects tab
	projects: { column: 'projects', validate: projects },

	// Contact tab
	contactMode: { column: 'contactMode', validate: contactMode },
	contactEmail: { column: 'contactEmail', validate: contactEmail },
	discordUsername: { column: 'discordUsername', validate: discordUsername },
	whatsapp: { column: 'whatsapp', validate: whatsapp },
	telegram: { column: 'telegram', validate: telegram }
};

/**
 * Turn a PATCH body into column updates. Unknown keys are ignored; a field the
 * caller may not write is skipped. Throws {@link FieldError} on the first
 * invalid value, and when nothing writable was sent.
 */
export function buildProfileUpdate(
	body: unknown,
	ctx: FieldContext
): Partial<typeof user.$inferInsert> {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		throw new FieldError('Send the fields to update as a JSON object.');
	}
	const updates: Partial<Record<Column, StoredValue>> = {};
	for (const [key, value] of Object.entries(body)) {
		if (!Object.hasOwn(PROFILE_FIELDS, key)) continue;
		const spec = PROFILE_FIELDS[key];
		if (spec.allowed && !spec.allowed(ctx)) continue;
		updates[spec.column] = spec.validate(value, ctx);
	}
	if (Object.keys(updates).length === 0) throw new FieldError('No valid fields to update.');
	// Every column in the table is nullable text, except contactMode (its
	// validator never returns null) and showOnWebsite (a boolean).
	return updates as Partial<typeof user.$inferInsert>;
}
