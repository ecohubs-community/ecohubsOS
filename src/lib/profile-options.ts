/**
 * The fixed options on a member profile, and how membership application
 * answers map onto them.
 *
 * Isomorphic: the editor shows these options, the server validates against
 * them, and the directory and profile pages turn stored ids into labels.
 *
 * The application form (on the public website) words its options differently,
 * e.g. "DAO / governance / Web3". Its answers are only ever offered as prefills
 * in the editor, mapped here in one place.
 */

// ---------------------------------------------------------------------------
// Areas of experience
// ---------------------------------------------------------------------------

export interface ExperienceArea {
	id: string;
	label: string;
	/** The application form's wording for the same area. */
	application: string;
}

export const EXPERIENCE_AREAS: readonly ExperienceArea[] = [
	{
		id: 'ecology',
		label: 'Ecology and permaculture',
		application: 'Ecology / permaculture / regenerative agriculture'
	},
	{ id: 'building', label: 'Natural building', application: 'Natural building / architecture' },
	{ id: 'energy', label: 'Energy systems', application: 'Energy systems / circular economy' },
	{ id: 'facilitation', label: 'Facilitation', application: 'Facilitation / conflict resolution' },
	{ id: 'governance', label: 'Governance', application: 'DAO / governance / Web3' },
	{ id: 'software', label: 'Software engineering', application: 'Software engineering' },
	{ id: 'design', label: 'UX and design', application: 'UX / UI / design' },
	{
		id: 'community',
		label: 'Community building',
		application: 'Community building / project management'
	},
	{ id: 'education', label: 'Education', application: 'Education / teaching' },
	{
		id: 'health',
		label: 'Health and wellbeing',
		application: 'Health / wellness / emotional support'
	},
	{ id: 'art', label: 'Art and storytelling', application: 'Art / culture / storytelling' }
];

const AREA_BY_ID = new Map(EXPERIENCE_AREAS.map((a) => [a.id, a]));
const AREA_BY_APPLICATION = new Map(EXPERIENCE_AREAS.map((a) => [norm(a.application), a]));

export function isExperienceArea(id: unknown): id is string {
	return typeof id === 'string' && AREA_BY_ID.has(id);
}

export function areaLabel(id: string): string | null {
	return AREA_BY_ID.get(id)?.label ?? null;
}

// ---------------------------------------------------------------------------
// Time per week
// ---------------------------------------------------------------------------

export interface TimeOption {
	id: string;
	label: string;
	application: string;
}

export const TIME_OPTIONS: readonly TimeOption[] = [
	{ id: '1-3', label: '1–3 hours a week', application: '1–3 hours' },
	{ id: '3-6', label: '3–6 hours a week', application: '3–6 hours' },
	{ id: '6-10', label: '6–10 hours a week', application: '6–10 hours' },
	{ id: '10+', label: '10+ hours a week', application: '10+ hours' },
	{ id: 'varies', label: 'It varies', application: 'It varies' }
];

const TIME_BY_ID = new Map(TIME_OPTIONS.map((t) => [t.id, t]));
const TIME_BY_APPLICATION = new Map(TIME_OPTIONS.map((t) => [norm(t.application), t]));

export function isTimeOption(id: unknown): id is string {
	return typeof id === 'string' && TIME_BY_ID.has(id);
}

export function timeLabel(id: string | null | undefined): string | null {
	return id ? (TIME_BY_ID.get(id)?.label ?? null) : null;
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

/** The application's 14 values, stored by label since both sides word them the same. */
export const PROFILE_VALUES: readonly string[] = [
	'Collaboration',
	'Community',
	'Transparency',
	'Regeneration',
	'Cooperation',
	'Sustainability',
	'Conscious communication',
	'Innovation',
	'Decentralized governance',
	'Ecological living',
	'Shared responsibility',
	'Resilience',
	'Cultural evolution',
	'Inner growth'
];

export function isProfileValue(v: unknown): v is string {
	return typeof v === 'string' && PROFILE_VALUES.includes(v);
}

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

export const PROFILE_LIMITS = {
	customTags: 10,
	customTagLength: 24,
	values: 3,
	projects: 5,
	projectTitle: 80,
	projectDescription: 200,
	projectUrl: 500,
	languageTag: 40,
	languages: 200,
	whyJoined: 1000,
	hopingToLearn: 1000,
	displayName: 100,
	location: 200,
	contribution: 2000
} as const;

// ---------------------------------------------------------------------------
// Languages: comma-separated text, edited as tags
// ---------------------------------------------------------------------------

/** "Spanish, English" → ["Spanish", "English"], trimmed and de-duplicated. */
export function parseLanguages(raw: string | null | undefined): string[] {
	if (!raw) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const part of raw.split(',')) {
		const tag = part.trim();
		if (!tag || seen.has(tag.toLowerCase())) continue;
		seen.add(tag.toLowerCase());
		out.push(tag);
	}
	return out;
}

export function joinLanguages(tags: readonly string[]): string {
	return tags.join(', ');
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface Project {
	title: string;
	description: string;
	url: string;
}

// ---------------------------------------------------------------------------
// JSON columns
// ---------------------------------------------------------------------------

/** Parse a JSON array column, returning [] for null or anything malformed. */
export function parseJsonArray<T = unknown>(raw: string | null | undefined): T[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? (parsed as T[]) : [];
	} catch {
		return [];
	}
}

/** The stored projects, dropping any entry that isn't shaped like one. */
export function parseProjects(raw: string | null | undefined): Project[] {
	return parseJsonArray<Record<string, unknown>>(raw)
		.filter((p) => p && typeof p === 'object' && typeof p.title === 'string')
		.map((p) => ({
			title: String(p.title),
			description: typeof p.description === 'string' ? p.description : '',
			url: typeof p.url === 'string' ? p.url : ''
		}));
}

export function parseStringArray(raw: string | null | undefined): string[] {
	return parseJsonArray(raw).filter((v): v is string => typeof v === 'string');
}

// ---------------------------------------------------------------------------
// Application answers → profile prefills
// ---------------------------------------------------------------------------

export interface ApplicationPrefill {
	displayName: string;
	location: string;
	languages: string;
	contribution: string;
	whyJoined: string;
	hopingToLearn: string;
	timePerWeek: string | null;
	experienceAreas: string[];
	experienceCustom: string[];
	profileValues: string[];
}

export const EMPTY_PREFILL: ApplicationPrefill = {
	displayName: '',
	location: '',
	languages: '',
	contribution: '',
	whyJoined: '',
	hopingToLearn: '',
	timePerWeek: null,
	experienceAreas: [],
	experienceCustom: [],
	profileValues: []
};

/** Lowercase, en dashes for hyphens, single spaces. */
function norm(s: string): string {
	return s.trim().toLowerCase().replace(/-/g, '–').replace(/\s+/g, ' ');
}

function str(v: unknown): string {
	return typeof v === 'string' ? v.trim() : '';
}

/**
 * Shorten to what the profile accepts, at a word break, so a long answer
 * doesn't make the whole Profile tab fail to save. The full answer stays on
 * the application.
 */
function fit(v: unknown, max: number): string {
	const s = str(v);
	if (s.length <= max) return s;
	return (
		s
			.slice(0, max - 1)
			.replace(/\s+\S*$/, '')
			.trimEnd() + '…'
	);
}

/** Keep only language tags the profile accepts, within the total length. */
function fitLanguages(v: unknown): string {
	const kept: string[] = [];
	for (const tag of parseLanguages(str(v))) {
		if (tag.length > PROFILE_LIMITS.languageTag) continue;
		if (joinLanguages([...kept, tag]).length > PROFILE_LIMITS.languages) break;
		kept.push(tag);
	}
	return joinLanguages(kept);
}

/**
 * Map an application's form data onto the profile's fields. Unknown or
 * malformed answers are dropped rather than guessed at.
 *
 * `motivation` becomes "Why I joined", not the bio.
 */
export function mapApplication(
	formData: Record<string, unknown>,
	fullName: string = ''
): ApplicationPrefill {
	const areas: string[] = [];
	const custom: string[] = [];
	const rawAreas = Array.isArray(formData.experienceAreas) ? formData.experienceAreas : [];
	for (const raw of rawAreas) {
		if (typeof raw !== 'string') continue;
		const area = AREA_BY_APPLICATION.get(norm(raw));
		if (area && !areas.includes(area.id)) areas.push(area.id);
	}
	// "Other" comes with free text. Split it into the member's own tags.
	for (const part of str(formData.experienceAreasOther).split(/[,;\n]/)) {
		const tag = part.trim().slice(0, PROFILE_LIMITS.customTagLength).trim();
		if (!tag || custom.some((c) => c.toLowerCase() === tag.toLowerCase())) continue;
		if (custom.length >= PROFILE_LIMITS.customTags) break;
		custom.push(tag);
	}

	const values: string[] = [];
	const rawValues = Array.isArray(formData.values) ? formData.values : [];
	for (const v of rawValues) {
		if (isProfileValue(v) && !values.includes(v)) values.push(v);
		if (values.length >= PROFILE_LIMITS.values) break;
	}

	const time = TIME_BY_APPLICATION.get(norm(str(formData.timeAvailability)));

	return {
		displayName: fit(fullName, PROFILE_LIMITS.displayName),
		location: fit(formData.location, PROFILE_LIMITS.location),
		languages: fitLanguages(formData.languages),
		contribution: fit(formData.contribution, PROFILE_LIMITS.contribution),
		whyJoined: fit(formData.motivation, PROFILE_LIMITS.whyJoined),
		hopingToLearn: fit(formData.receiveLearn, PROFILE_LIMITS.hopingToLearn),
		timePerWeek: time?.id ?? null,
		experienceAreas: areas,
		experienceCustom: custom,
		profileValues: values
	};
}
