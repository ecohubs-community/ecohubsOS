import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { POLICY, xpFromEco } from '$lib/policy';
import { TASK_SIZES, formatReward, getSize, isTaskSize } from './sizes';

describe('task sizes', () => {
	it('lists the four sizes smallest first, with their ECO and descriptions', () => {
		expect(TASK_SIZES.map((s) => [s.id, s.label, s.description, s.eco])).toEqual([
			['trivial', 'Trivial', 'A quick fix or a small tweak', 30],
			['easy', 'Easy', 'Under an hour', 100],
			['medium', 'Medium', 'One to four hours', 250],
			['hard', 'Hard', 'Four to eight hours', 475]
		]);
	});

	it('pays 45, 150, 375 and 713 XP at the 1.5 ratio', () => {
		expect(POLICY.grants.ecoToXpRatio).toBe(1.5);
		// 475 × 1.5 = 712.5, rounded half up as Puckstack did.
		expect(TASK_SIZES.map((s) => s.xp)).toEqual([45, 150, 375, 713]);
	});

	it('derives XP with the same rule as grants', () => {
		for (const s of TASK_SIZES) expect(s.xp).toBe(xpFromEco(s.eco));
	});

	it('cannot be changed at runtime', () => {
		expect(Object.isFrozen(TASK_SIZES)).toBe(true);
		expect(TASK_SIZES.every((s) => Object.isFrozen(s))).toBe(true);
	});

	it('looks a size up by id', () => {
		expect(getSize('medium')).toBe(TASK_SIZES[2]);
	});

	it('recognises exactly the four ids', () => {
		for (const id of ['trivial', 'easy', 'medium', 'hard']) expect(isTaskSize(id)).toBe(true);
		for (const v of ['huge', 'Medium', '', ' medium', null, undefined, 3, {}]) {
			expect(isTaskSize(v)).toBe(false);
		}
	});

	it('words a reward one way', () => {
		const medium = getSize('medium');
		expect(formatReward(medium.eco, medium.xp)).toBe('250 ECO · 375 XP');
	});

	it('stays importable from the browser', () => {
		// Both this module and the policy it reads must stay clear of server code.
		for (const rel of ['./sizes.ts', '../policy.ts']) {
			const source = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
			expect(source).not.toMatch(/from ['"]\$lib\/server/);
		}
	});
});
