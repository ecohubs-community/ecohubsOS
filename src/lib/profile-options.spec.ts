import { describe, expect, it } from 'vitest';
import {
	EXPERIENCE_AREAS,
	areaLabel,
	joinLanguages,
	mapApplication,
	parseLanguages,
	parseProjects,
	timeLabel
} from './profile-options';

describe('mapApplication', () => {
	it('maps every application area label onto one of the 11 fixed areas', () => {
		const labels = [
			'Ecology / permaculture / regenerative agriculture',
			'Natural building / architecture',
			'Energy systems / circular economy',
			'Facilitation / conflict resolution',
			'DAO / governance / Web3',
			'Software engineering',
			'UX / UI / design',
			'Community building / project management',
			'Education / teaching',
			'Health / wellness / emotional support',
			'Art / culture / storytelling'
		];
		const p = mapApplication({ experienceAreas: labels });
		expect(p.experienceAreas).toEqual(EXPERIENCE_AREAS.map((a) => a.id));
		expect(p.experienceAreas.map(areaLabel)).toContain('Governance');
		expect(p.experienceAreas.map(areaLabel)).toContain('UX and design');
	});

	it('turns "Other" and its free text into the member\'s own tags', () => {
		const p = mapApplication({
			experienceAreas: ['Other', 'UX / UI / design'],
			experienceAreasOther: 'Retrofits, old buildings; a very long tag that keeps on going'
		});
		expect(p.experienceAreas).toEqual(['design']);
		expect(p.experienceCustom).toEqual(['Retrofits', 'old buildings', 'a very long tag that kee']);
	});

	it('drops labels it does not know', () => {
		expect(mapApplication({ experienceAreas: ['Juggling', 42] }).experienceAreas).toEqual([]);
	});

	it('maps time availability onto the weekly options, hyphen or en dash', () => {
		expect(mapApplication({ timeAvailability: '1–3 hours' }).timePerWeek).toBe('1-3');
		expect(mapApplication({ timeAvailability: '3-6 hours' }).timePerWeek).toBe('3-6');
		expect(mapApplication({ timeAvailability: 'It varies' }).timePerWeek).toBe('varies');
		expect(mapApplication({ timeAvailability: 'whenever' }).timePerWeek).toBeNull();
		expect(timeLabel('1-3')).toBe('1–3 hours a week');
	});

	it('keeps at most three known values', () => {
		const p = mapApplication({
			values: ['Community', 'Nonsense', 'Transparency', 'Resilience', 'Inner growth']
		});
		expect(p.profileValues).toEqual(['Community', 'Transparency', 'Resilience']);
	});

	it('puts motivation into why-joined and receiveLearn into hoping-to-learn, not the bio', () => {
		const p = mapApplication(
			{ motivation: ' I want to help. ', receiveLearn: 'Consent decisions', location: 'Lisbon' },
			'Mara Lindqvist'
		);
		expect(p.whyJoined).toBe('I want to help.');
		expect(p.hopingToLearn).toBe('Consent decisions');
		expect(p.location).toBe('Lisbon');
		expect(p.displayName).toBe('Mara Lindqvist');
		expect(p).not.toHaveProperty('bio');
	});

	it('copes with an empty or odd form', () => {
		const p = mapApplication({ experienceAreas: 'not a list', values: null });
		expect(p.experienceAreas).toEqual([]);
		expect(p.profileValues).toEqual([]);
		expect(p.timePerWeek).toBeNull();
	});
});

describe('mapApplication lengths', () => {
	it('shortens long answers to what the profile accepts, at a word break', () => {
		const long = 'word '.repeat(300).trim();
		const p = mapApplication({ motivation: long, receiveLearn: long, contribution: long });
		expect(p.whyJoined.length).toBeLessThanOrEqual(1000);
		expect(p.whyJoined.endsWith('word…')).toBe(true);
		expect(p.hopingToLearn.length).toBeLessThanOrEqual(1000);
		expect(p.contribution).toBe(long);
	});

	it('keeps only languages the profile accepts', () => {
		const p = mapApplication({
			languages: `English, ${'x'.repeat(41)}, ${Array.from({ length: 40 }, (_, i) => `Lang${i}`).join(', ')}`
		});
		expect(p.languages.startsWith('English, Lang0')).toBe(true);
		expect(p.languages.length).toBeLessThanOrEqual(200);
		expect(p.languages).not.toContain('xxx');
	});
});

describe('languages as tags', () => {
	it('splits comma-separated text, trimming and dropping duplicates', () => {
		expect(parseLanguages(' Spanish, English,, spanish ,Catalan')).toEqual([
			'Spanish',
			'English',
			'Catalan'
		]);
		expect(parseLanguages(null)).toEqual([]);
	});

	it('joins with a comma and a space, so the stored text keeps its format', () => {
		expect(joinLanguages(['Spanish', 'English'])).toBe('Spanish, English');
		expect(joinLanguages(parseLanguages('German,English'))).toBe('German, English');
	});
});

describe('parseProjects', () => {
	it('drops entries that are not projects', () => {
		const raw = JSON.stringify([
			{ title: 'Barn', description: 'Oak frame', url: 'https://example.org' },
			{ nope: true },
			'string'
		]);
		expect(parseProjects(raw)).toEqual([
			{ title: 'Barn', description: 'Oak frame', url: 'https://example.org' }
		]);
		expect(parseProjects('not json')).toEqual([]);
	});
});
