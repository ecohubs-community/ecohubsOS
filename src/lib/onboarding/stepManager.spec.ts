import { describe, it, expect, beforeEach } from 'vitest';
import {
	createDefaultSteps,
	isSubStepEnabled,
	markSubStepCompleted,
	applyProgress,
	completionRequiredSubstepIds,
	extractProgress,
	requiredSubstepIds,
	loadSteps,
	saveSteps
} from './stepManager';

// Polyfill localStorage for tests
class MemoryStorage {
	store = new Map<string, string>();
	getItem(key: string) {
		return this.store.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.store.set(key, value);
	}
	removeItem(key: string) {
		this.store.delete(key);
	}
	clear() {
		this.store.clear();
	}
}

// @ts-expect-error - assign global
globalThis.localStorage = new MemoryStorage();

describe('stepManager', () => {
	beforeEach(() => {
		// reset storage between tests
		(globalThis.localStorage as unknown as MemoryStorage).clear();
	});

	it('enables only the first sub-step initially', () => {
		// Pick a step that has 2+ substeps so the "next is disabled" assertion
		// is meaningful.
		const steps = createDefaultSteps();
		const step = steps.find((s) => (s.subSteps?.length ?? 0) >= 2)!;
		expect(isSubStepEnabled(step, 0)).toBe(true);
		expect(isSubStepEnabled(step, 1)).toBe(false);
	});

	it('enables next sub-step after completion', () => {
		let steps = createDefaultSteps();
		const target = steps.find((s) => (s.subSteps?.length ?? 0) >= 2)!;
		const stepId = target.id;
		const subId = target.subSteps![0].id;
		steps = markSubStepCompleted(steps, stepId, subId);
		const updated = steps.find((s) => s.id === stepId)!;
		expect(updated.subSteps![0].completed).toBe(true);
		expect(isSubStepEnabled(updated, 1)).toBe(true);
	});

	it('persists and loads state from localStorage', () => {
		let steps = createDefaultSteps();
		const stepId = steps[1].id;
		const subId = steps[1].subSteps![0].id;
		steps = markSubStepCompleted(steps, stepId, subId);
		saveSteps(steps);
		const loaded = loadSteps();
		const step = loaded.find((s) => s.id === stepId)!;
		expect(step.subSteps![0].completed).toBe(true);
	});

	it('asks for the manifesto, a profile and Discord, and nothing on Puckstack', () => {
		expect(createDefaultSteps().map((s) => s.id)).toEqual(['manifesto', 'profile', 'discord']);
		expect(requiredSubstepIds().filter((id) => id.startsWith('puckstack'))).toEqual([]);
		expect(completionRequiredSubstepIds()).toEqual([
			'manifesto-sign',
			'profile-setup',
			'discord-connect'
		]);
	});

	it('drops a Puckstack step a browser still has stored, and keeps the rest', () => {
		// What localStorage holds for someone who was on the Puckstack step.
		const stored = createDefaultSteps();
		stored.splice(2, 0, {
			id: 'puckstack',
			title: 'Create Puckstack Account',
			subSteps: [{ id: 'puckstack-signup', title: 'Sign up', actions: [] }]
		});
		saveSteps(stored);
		markSubStepCompleted(loadSteps(), 'manifesto', 'manifesto-sign');

		const steps = applyProgress(createDefaultSteps(), extractProgress(loadSteps()));

		expect(steps.map((s) => [s.id, !!s.completed])).toEqual([
			['manifesto', true],
			['profile', false],
			['discord', false]
		]);
	});
});
