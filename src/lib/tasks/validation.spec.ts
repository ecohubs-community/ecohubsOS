import { describe, expect, it } from 'vitest';
import {
	MESSAGES,
	isSafeLink,
	validateComment,
	validateGroupFields,
	validateNote,
	validateProofFields,
	validateTaskFields
} from './validation';

const ok = {
	title: 'Translate the glossary',
	descriptionMd: 'Translate the RCOS glossary into Spanish.',
	deliverable: 'A Spanish glossary is online.',
	size: 'easy'
};

describe('validateTaskFields', () => {
	it('accepts a good task and defaults the audience to everyone', () => {
		const { value, errors } = validateTaskFields(ok);
		expect(errors).toEqual({});
		expect(value?.whoCanTake).toBe('everyone');
	});

	it('says pick a size when none is given', () => {
		expect(validateTaskFields({ ...ok, size: '' }).errors.size).toBe(MESSAGES.size);
	});

	it('enforces lengths after trimming', () => {
		const { errors } = validateTaskFields({
			...ok,
			title: '  ab  ',
			descriptionMd: 'short',
			deliverable: 'x'
		});
		expect(Object.keys(errors).sort()).toEqual(['deliverable', 'descriptionMd', 'title']);
	});

	it('refuses an unknown audience', () => {
		expect(validateTaskFields({ ...ok, whoCanTake: 'everybody' }).errors.whoCanTake).toBeTruthy();
	});
});

describe('validateGroupFields', () => {
	const step = (startsAfter: number[] = []) => ({ ...ok, startsAfter });

	it('accepts links to earlier steps only', () => {
		const { value } = validateGroupFields({
			title: 'Plan the meetup',
			steps: [step(), step([0]), step([0, 1])]
		});
		expect(value?.steps[2].startsAfter).toEqual([0, 1]);
	});

	it('refuses a forward link', () => {
		const { value, errors } = validateGroupFields({
			title: 'Plan the meetup',
			steps: [step(), step([2]), step()]
		});
		expect(value).toBeNull();
		expect(errors['steps.1.startsAfter']).toBeTruthy();
	});

	it('needs 2 to 15 steps', () => {
		expect(
			validateGroupFields({ title: 'Plan the meetup', steps: [step()] }).errors.steps
		).toBeTruthy();
		expect(
			validateGroupFields({
				title: 'Plan the meetup',
				steps: Array.from({ length: 16 }, () => step())
			}).errors.steps
		).toBeTruthy();
	});

	it('keys step errors by index', () => {
		const { errors } = validateGroupFields({
			title: 'Plan the meetup',
			steps: [step(), { ...ok, size: 'huge' }]
		});
		expect(errors['steps.1.size']).toBe(MESSAGES.size);
	});
});

describe('proofs', () => {
	it('accepts text, https links and image names', () => {
		const { value } = validateProofFields({
			bodyMd: 'I translated every entry.',
			links: ['https://example.com/doc'],
			images: ['abc123.webp', 'abc123.webp']
		});
		expect(value).toEqual({
			bodyMd: 'I translated every entry.',
			links: ['https://example.com/doc'],
			images: ['abc123.webp']
		});
	});

	it('refuses a javascript link', () => {
		expect(isSafeLink('javascript:alert(1)')).toBe(false);
		expect(
			validateProofFields({ bodyMd: 'I did the thing well.', links: ['javascript:alert(1)'] }).value
		).toBeNull();
	});

	it('keeps each link once', () => {
		const { value } = validateProofFields({
			bodyMd: 'I did the thing well.',
			links: ['https://a.example', 'https://a.example']
		});
		expect(value?.links).toEqual(['https://a.example']);
	});

	it('refuses a path as an image name', () => {
		expect(
			validateProofFields({ bodyMd: 'I did the thing well.', images: ['../avatars/x.webp'] }).value
		).toBeNull();
	});

	it('caps links and photos at 5', () => {
		const six = Array.from({ length: 6 }, (_, i) => `https://e.com/${i}`);
		expect(validateProofFields({ bodyMd: 'I did the thing well.', links: six }).errors.links).toBe(
			MESSAGES.tooManyLinks
		);
	});
});

describe('notes and comments', () => {
	it('needs a note when asking for changes, not when approving', () => {
		expect(validateNote('', true).error).toBe(MESSAGES.note);
		expect(validateNote('  ', false)).toEqual({ value: null, error: null });
		expect(validateNote('x'.repeat(1001), false).error).toBe(MESSAGES.noteLong);
	});

	it('needs a comment to say something', () => {
		expect(validateComment(' ').error).toBe(MESSAGES.comment);
		expect(validateComment('Thanks!').value).toBe('Thanks!');
	});
});
