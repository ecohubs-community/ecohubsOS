import { describe, expect, it } from 'vitest';
import { bonusShares, groupBonusFor, penaltyFor, settledPayout, taskPayout } from './payout';
import { xpFromEco } from '$lib/policy';

describe('taskPayout', () => {
	it.each([
		['on time', true, false, 125, 188],
		['late', false, true, 90, 135],
		['on time first, late after changes', true, true, 115, 173],
		['neither', false, false, 100, 150]
	])('%s', (_, bonusEarned, wentOverdue, eco, xp) => {
		const p = taskPayout({ base: 100, bonusEarned, wentOverdue });
		expect(p.eco).toBe(eco);
		expect(p.xp).toBe(xp);
	});

	it('rounds the ECO once, then derives XP from it', () => {
		// 475 × 1.25 = 593.75 → 594; 594 × 1.5 = 891.
		const p = taskPayout({ base: 475, bonusEarned: true, wentOverdue: false });
		expect(p.taskEco).toBe(594);
		expect(p.xp).toBe(xpFromEco(594));
		// 30 × 1.25 = 37.5 → 38.
		expect(taskPayout({ base: 30, bonusEarned: true, wentOverdue: false }).taskEco).toBe(38);
	});

	it('never makes XP from a boost', () => {
		const p = taskPayout({ base: 100, bonusEarned: true, wentOverdue: false, boosts: [25, 50] });
		expect(p.eco).toBe(200);
		expect(p.xp).toBe(188);
		expect(p.boostEco).toBe(75);
	});
});

describe('settledPayout', () => {
	const late = { base: 450, bonusEarned: false, wentOverdue: true };

	it('is the worked-out payout when nothing is on record, or the record agrees', () => {
		for (const recorded of [undefined, null, 405])
			expect(settledPayout(recorded, late)).toEqual({ ...taskPayout(late), adjustedEco: 0 });
	});

	it('goes by the record when it differs, with one adjustment instead of the parts', () => {
		expect(settledPayout(507, late)).toEqual({
			eco: 507,
			xp: 761,
			taskEco: 507,
			onTimeEco: 0,
			lateEco: 0,
			boostEco: 0,
			adjustedEco: 57
		});
		expect(settledPayout(0, late)).toMatchObject({ eco: 0, xp: 0, adjustedEco: -450 });
	});

	it('adds boosts on top of the record, and no XP for them', () => {
		expect(settledPayout(507, { ...late, boosts: [20] })).toMatchObject({ eco: 527, xp: 761 });
	});
});

describe('penalties and the group bonus', () => {
	it('takes 10% of the base, rounded', () => {
		expect(penaltyFor(100)).toBe(10);
		expect(penaltyFor(475)).toBe(48);
		expect(penaltyFor(30)).toBe(3);
	});

	it('fixes the bonus at 10% of the steps', () => {
		expect(groupBonusFor([250, 100, 100])).toBe(45);
	});

	it('splits by what each step pays', () => {
		expect(bonusShares(45, [250, 100, 100])).toEqual([25, 10, 10]);
	});

	it('always adds up, ties to the earlier step', () => {
		const shares = bonusShares(10, [100, 100, 100]);
		expect(shares).toEqual([4, 3, 3]);
		for (const bases of [
			[30, 30, 475],
			[100, 250],
			[30, 30, 30, 30, 30, 30, 30]
		]) {
			const bonus = groupBonusFor(bases);
			expect(bonusShares(bonus, bases).reduce((a, b) => a + b, 0)).toBe(bonus);
		}
	});

	it('pays nothing out of nothing', () => {
		expect(bonusShares(0, [100, 100])).toEqual([0, 0]);
	});
});
