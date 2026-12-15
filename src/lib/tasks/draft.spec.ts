import { describe, expect, it } from 'vitest';
import { blankStep, groupPayload, moveStep, removeStep, type StepDraft } from './draft';

function steps(): StepDraft[] {
	const a = { ...blankStep('a'), title: 'Checklist', size: 'medium' as const };
	const b = { ...blankStep('b'), title: 'Travel', size: 'easy' as const };
	const c = { ...blankStep('c'), title: 'Report', size: 'easy' as const, startsAfter: ['a', 'b'] };
	return [a, b, c];
}

describe('steps draft', () => {
	it('drops a link when its prerequisite moves after the step', () => {
		const moved = moveStep(steps(), 2, -1); // Report above Travel
		expect(moved.map((s) => s.key)).toEqual(['a', 'c', 'b']);
		expect(moved[1].startsAfter).toEqual(['a']);
	});

	it('keeps links that still point back', () => {
		const moved = moveStep(steps(), 0, 1); // Travel first, Checklist second
		expect(moved[2].startsAfter).toEqual(['a', 'b']);
	});

	it('ignores a move off either end', () => {
		const s = steps();
		expect(moveStep(s, 0, -1)).toBe(s);
		expect(moveStep(s, 2, 1)).toBe(s);
	});

	it('removes links to a removed step', () => {
		const left = removeStep(steps(), 1);
		expect(left.map((s) => s.key)).toEqual(['a', 'c']);
		expect(left[1].startsAfter).toEqual(['a']);
	});

	it('sends links as positions', () => {
		const p = groupPayload('Visit', moveStep(steps(), 0, 1), 'everyone');
		expect(p.steps.map((s) => s.startsAfter)).toEqual([[], [], [1, 0]]);
		expect(p.steps.every((s) => s.whoCanTake === 'everyone')).toBe(true);
	});
});
