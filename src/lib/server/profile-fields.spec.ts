import { describe, expect, it } from 'vitest';
import {
	FieldError,
	buildProfileUpdate,
	discordUsername,
	telegram,
	whatsapp,
	type FieldContext
} from './profile-fields';

const member: FieldContext = { isStewardOrAdmin: false, accountEmail: 'me@example.org' };
const steward: FieldContext = { ...member, isStewardOrAdmin: true };

function fails(body: unknown, ctx = member): string {
	try {
		buildProfileUpdate(body, ctx);
	} catch (e) {
		if (e instanceof FieldError) return e.message;
		throw e;
	}
	throw new Error('expected a FieldError');
}

describe('buildProfileUpdate', () => {
	it('maps fields onto columns, trimming text and storing empty as NULL', () => {
		expect(buildProfileUpdate({ displayName: '  Elena ', bio: '   ' }, member)).toEqual({
			displayName: 'Elena',
			bio: null
		});
	});

	it('ignores unknown keys but refuses a body with nothing writable', () => {
		expect(buildProfileUpdate({ bio: 'Hi', isAdmin: true }, member)).toEqual({ bio: 'Hi' });
		expect(fails({ isAdmin: true })).toMatch(/No valid fields/);
		expect(fails(['bio'])).toMatch(/JSON object/);
	});

	it('refuses text over its limit instead of cutting it', () => {
		expect(fails({ bio: 'x'.repeat(2001) })).toMatch(/at most 2000/);
		expect(fails({ bio: 42 })).toMatch(/must be text/);
	});

	it('lets only stewards and admins set the scheduling link', () => {
		expect(fails({ meetingSchedulingUrl: 'https://cal.com/me' })).toMatch(/No valid fields/);
		expect(buildProfileUpdate({ meetingSchedulingUrl: 'https://cal.com/me' }, steward)).toEqual({
			meetingSchedulingUrl: 'https://cal.com/me'
		});
		expect(fails({ meetingSchedulingUrl: 'javascript:alert(1)' }, steward)).toMatch(/http/);
	});

	it('keeps languages as comma-separated text, from text or tags', () => {
		expect(buildProfileUpdate({ languages: ['Spanish', ' English', 'spanish'] }, member)).toEqual({
			languages: 'Spanish, English'
		});
		expect(buildProfileUpdate({ languages: 'German,English' }, member)).toEqual({
			languages: 'German, English'
		});
		expect(fails({ languages: ['x'.repeat(41)] })).toMatch(/at most 40/);
	});

	it('accepts only the fixed time, area and value options', () => {
		expect(buildProfileUpdate({ timePerWeek: '3-6' }, member)).toEqual({ timePerWeek: '3-6' });
		expect(fails({ timePerWeek: 'lots' })).toMatch(/options/);
		expect(buildProfileUpdate({ experienceAreas: ['governance', 'design'] }, member)).toEqual({
			experienceAreas: '["governance","design"]'
		});
		expect(fails({ experienceAreas: ['juggling'] })).toMatch(/options/);
		expect(
			fails({ profileValues: ['Community', 'Transparency', 'Resilience', 'Innovation'] })
		).toMatch(/at most 3/);
		expect(fails({ profileValues: ['Greed'] })).toMatch(/options/);
		expect(buildProfileUpdate({ profileValues: [] }, member)).toEqual({ profileValues: null });
	});

	it("caps the member's own tags by count and length", () => {
		expect(
			buildProfileUpdate({ experienceCustom: ['Retrofits', 'retrofits', ' '] }, member)
		).toEqual({ experienceCustom: '["Retrofits"]' });
		expect(fails({ experienceCustom: ['x'.repeat(25)] })).toMatch(/24/);
		expect(fails({ experienceCustom: Array.from({ length: 11 }, (_, i) => `tag${i}`) })).toMatch(
			/at most 10/
		);
		// Duplicates don't count; the eleventh distinct tag is refused straight away.
		expect(
			fails({
				experienceCustom: [
					...Array(30).fill('Same'),
					...Array.from({ length: 20_000 }, (_, i) => `t${i}`)
				]
			})
		).toMatch(/at most 10/);
	});

	describe('projects', () => {
		const p = (over: Record<string, unknown> = {}) => ({
			title: 'Barn',
			description: 'Oak frame',
			url: 'https://example.org/barn',
			...over
		});

		it('stores up to five, dropping empty cards', () => {
			const out = buildProfileUpdate(
				{ projects: [p(), { title: '', description: '', url: '' }] },
				member
			);
			expect(JSON.parse(out.projects as string)).toEqual([p()]);
			expect(fails({ projects: Array.from({ length: 6 }, () => p()) })).toMatch(/at most 5/);
		});

		it('accepts only http and https links', () => {
			expect(fails({ projects: [p({ url: 'javascript:alert(1)' })] })).toMatch(/http/);
			expect(fails({ projects: [p({ url: 'data:text/html,hi' })] })).toMatch(/http/);
			expect(fails({ projects: [p({ url: 'example.org' })] })).toMatch(/https/);
			expect(buildProfileUpdate({ projects: [p({ url: '' })] }, member).projects).toContain(
				'"url":""'
			);
		});

		it('needs a title and caps the description at 200', () => {
			expect(fails({ projects: [p({ title: '' })] })).toMatch(/title/);
			expect(fails({ projects: [p({ description: 'x'.repeat(201) })] })).toMatch(/200/);
		});
	});

	describe('contact settings', () => {
		it('takes only the three modes', () => {
			expect(buildProfileUpdate({ contactMode: 'request' }, member)).toEqual({
				contactMode: 'request'
			});
			expect(fails({ contactMode: 'friends' })).toMatch(/Choose/);
			expect(fails({ contactMode: null })).toMatch(/Choose/);
		});

		it('checks the email, and stores the account email as NULL', () => {
			expect(buildProfileUpdate({ contactEmail: 'Me@Example.org' }, member)).toEqual({
				contactEmail: null
			});
			expect(buildProfileUpdate({ contactEmail: 'other@example.org' }, member)).toEqual({
				contactEmail: 'other@example.org'
			});
			expect(fails({ contactEmail: 'not an email' })).toMatch(/doesn't look right/);
		});
	});
});

describe('channel validators', () => {
	it('WhatsApp: 8–15 digits, optional +, separators dropped', () => {
		expect(whatsapp('+34 600 000 000')).toBe('+34600000000');
		expect(whatsapp('(030) 1234-5678')).toBe('03012345678');
		expect(() => whatsapp('+34 600')).toThrow(FieldError);
		expect(() => whatsapp('1234567890123456')).toThrow(FieldError);
		expect(() => whatsapp('+34-abc-000000')).toThrow(FieldError);
		expect(whatsapp('')).toBeNull();
	});

	it('Telegram: 5–32 letters, digits or _, leading @ dropped', () => {
		expect(telegram('@tferreyra')).toBe('tferreyra');
		expect(() => telegram('abc')).toThrow(FieldError);
		expect(() => telegram('has space')).toThrow(FieldError);
		expect(() => telegram('a'.repeat(33))).toThrow(FieldError);
	});

	it("Discord: the platform's own rules, lowercased", () => {
		expect(discordUsername('@Elena.V')).toBe('elena.v');
		expect(discordUsername('mara_lindqvist')).toBe('mara_lindqvist');
		expect(() => discordUsername('a')).toThrow(FieldError);
		expect(() => discordUsername('two..dots')).toThrow(FieldError);
		expect(() => discordUsername('name#1234')).toThrow(FieldError);
	});
});
