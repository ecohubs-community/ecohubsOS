/**
 * Field limits for tasks and proofs. Isomorphic: the form shows these messages
 * and the server enforces the same rules with them.
 */

import { POLICY } from '$lib/policy';
import { isTaskSize, type TaskSize } from '$lib/tasks/sizes';
import { isTaskAudience, type TaskAudience } from '$lib/tasks/types';

export const LIMITS = {
	title: { min: 4, max: 100 },
	description: { min: 20, max: 5000 },
	deliverable: { min: 5, max: 1000 },
	groupTitle: { min: 4, max: 100 },
	proofBody: { min: 10, max: 2000 },
	proofLinks: 5,
	proofImages: 5,
	link: 500,
	reviewNote: { min: 1, max: 1000 },
	comment: { min: 1, max: 2000 }
} as const;

export const MESSAGES = {
	title: 'Give it a title of at least 4 characters.',
	titleLong: 'Keep the title under 100 characters.',
	description: 'Say what needs doing in at least 20 characters.',
	descriptionLong: 'Keep the description under 5000 characters.',
	deliverable: "Say how you'll know it's finished, in a few words.",
	deliverableLong: 'Keep "Done when" under 1000 characters.',
	size: 'Pick a size. It sets what the task pays.',
	audience: 'Pick who can work on it.',
	groupTitle: 'Give the whole task a title of at least 4 characters.',
	proofBody: 'Say what you did in at least 10 characters.',
	proofBodyLong: 'Keep it under 2000 characters.',
	link: 'Links must start with http:// or https://.',
	tooManyLinks: 'Add at most 5 links.',
	tooManyImages: 'Add at most 5 photos.',
	note: 'Say what needs changing.',
	noteLong: 'Keep the note under 1000 characters.',
	comment: 'Write something first.',
	commentLong: 'Keep comments under 2000 characters.'
} as const;

export interface TaskInput {
	title: string;
	descriptionMd: string;
	deliverable: string;
	size: TaskSize;
	whoCanTake: TaskAudience;
}

export interface StepInput extends TaskInput {
	/** 0-based indexes of earlier steps this one starts after. */
	startsAfter: number[];
}

export interface GroupInput {
	title: string;
	steps: StepInput[];
}

export type FieldErrors = Record<string, string>;

function str(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function lengthError(
	value: string,
	limit: { min: number; max: number },
	short: string,
	long: string
): string | null {
	if (value.length < limit.min) return short;
	if (value.length > limit.max) return long;
	return null;
}

/**
 * Check one task's fields. Errors are keyed by field, prefixed with `prefix`
 * (e.g. `steps.1.`) for steps.
 */
export function validateTaskFields(
	raw: Record<string, unknown>,
	prefix = ''
): { value: TaskInput | null; errors: FieldErrors } {
	const errors: FieldErrors = {};
	const title = str(raw.title);
	const descriptionMd = str(raw.descriptionMd);
	const deliverable = str(raw.deliverable);
	const size = raw.size;
	const whoCanTake = raw.whoCanTake ?? 'everyone';

	const t = lengthError(title, LIMITS.title, MESSAGES.title, MESSAGES.titleLong);
	if (t) errors[prefix + 'title'] = t;
	const d = lengthError(
		descriptionMd,
		LIMITS.description,
		MESSAGES.description,
		MESSAGES.descriptionLong
	);
	if (d) errors[prefix + 'descriptionMd'] = d;
	const w = lengthError(
		deliverable,
		LIMITS.deliverable,
		MESSAGES.deliverable,
		MESSAGES.deliverableLong
	);
	if (w) errors[prefix + 'deliverable'] = w;
	if (!isTaskSize(size)) errors[prefix + 'size'] = MESSAGES.size;
	if (!isTaskAudience(whoCanTake)) errors[prefix + 'whoCanTake'] = MESSAGES.audience;

	if (Object.keys(errors).length > 0) return { value: null, errors };
	return {
		value: {
			title,
			descriptionMd,
			deliverable,
			size: size as TaskSize,
			whoCanTake: whoCanTake as TaskAudience
		},
		errors
	};
}

/**
 * Check a task with steps: the group title, each step, and that every
 * "Starts after" names an earlier step only — so step 1 always starts at
 * once and the links cannot form a cycle.
 */
export function validateGroupFields(raw: Record<string, unknown>): {
	value: GroupInput | null;
	errors: FieldErrors;
} {
	const errors: FieldErrors = {};
	const title = str(raw.title);
	const t = lengthError(title, LIMITS.groupTitle, MESSAGES.groupTitle, MESSAGES.titleLong);
	if (t) errors.title = t;

	const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
	const { minSteps, maxSteps } = POLICY.tasks;
	if (rawSteps.length < minSteps || rawSteps.length > maxSteps) {
		errors.steps = `A task with steps has ${minSteps} to ${maxSteps} steps.`;
		return { value: null, errors };
	}

	const steps: StepInput[] = [];
	rawSteps.forEach((rawStep: unknown, i: number) => {
		const obj = (rawStep && typeof rawStep === 'object' ? rawStep : {}) as Record<string, unknown>;
		const { value, errors: stepErrors } = validateTaskFields(obj, `steps.${i}.`);
		Object.assign(errors, stepErrors);
		const after = Array.isArray(obj.startsAfter) ? obj.startsAfter : [];
		const valid = after.every((n) => Number.isInteger(n) && n >= 0 && n < i);
		if (!valid) errors[`steps.${i}.startsAfter`] = 'A step can only start after earlier steps.';
		if (value && valid) steps.push({ ...value, startsAfter: [...new Set(after as number[])] });
	});

	if (Object.keys(errors).length > 0) return { value: null, errors };
	return { value: { title, steps }, errors };
}

export interface ProofInput {
	bodyMd: string;
	links: string[];
	images: string[];
}

/** A proof image name: what the upload route returns, never a path. */
export const IMAGE_NAME = /^[a-z0-9]+\.(webp|jpg)$/;

export function isSafeLink(value: string): boolean {
	if (value.length > LIMITS.link) return false;
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
}

export function validateProofFields(raw: Record<string, unknown>): {
	value: ProofInput | null;
	errors: FieldErrors;
} {
	const errors: FieldErrors = {};
	const bodyMd = str(raw.bodyMd);
	const b = lengthError(bodyMd, LIMITS.proofBody, MESSAGES.proofBody, MESSAGES.proofBodyLong);
	if (b) errors.bodyMd = b;

	const links = [...new Set((Array.isArray(raw.links) ? raw.links : []).map(str).filter(Boolean))];
	if (links.length > LIMITS.proofLinks) errors.links = MESSAGES.tooManyLinks;
	else if (!links.every(isSafeLink)) errors.links = MESSAGES.link;

	const images = Array.isArray(raw.images) ? raw.images : [];
	if (images.length > LIMITS.proofImages) errors.images = MESSAGES.tooManyImages;
	else if (!images.every((n) => typeof n === 'string' && IMAGE_NAME.test(n)))
		errors.images = 'One of the photos could not be found. Add it again.';

	if (Object.keys(errors).length > 0) return { value: null, errors };
	return { value: { bodyMd, links, images: [...new Set(images as string[])] }, errors };
}

/** A review note: required when asking for changes, optional on approval. */
export function validateNote(
	raw: unknown,
	required: boolean
): { value: string | null; error: string | null } {
	const note = str(raw);
	if (!note) return required ? { value: null, error: MESSAGES.note } : { value: null, error: null };
	if (note.length > LIMITS.reviewNote.max) return { value: null, error: MESSAGES.noteLong };
	return { value: note, error: null };
}

export function validateComment(raw: unknown): { value: string | null; error: string | null } {
	const body = str(raw);
	const e = lengthError(body, LIMITS.comment, MESSAGES.comment, MESSAGES.commentLong);
	return e ? { value: null, error: e } : { value: body, error: null };
}
