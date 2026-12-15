import { describe, expect, it } from 'vitest';
import { FORMER_MEMBER } from '$lib/members';
import { boostChip, boostedBy, shortName, thankedBy } from './words';

const line = (boosts: { name: string; eco: number }[]) => {
	const { who, amount } = boostedBy(boosts);
	return `${who} boosted it${amount}`;
};

describe('boosts in words', () => {
	it('says one amount once when everyone gave the same', () => {
		expect(
			line([
				{ name: 'Ana P.', eco: 25 },
				{ name: 'Tomás L.', eco: 25 }
			])
		).toBe('Ana P. and Tomás L. boosted it, 25 ECO each');
		expect(line([{ name: 'Ana P.', eco: 50 }])).toBe('Ana P. boosted it, 50 ECO');
	});

	it('names each amount when they differ', () => {
		expect(
			line([
				{ name: 'Ana P.', eco: 50 },
				{ name: 'Tomás L.', eco: 25 }
			])
		).toBe('Ana P. (50 ECO) and Tomás L. (25 ECO) boosted it');
	});

	it('counts people on a card only when there are several', () => {
		expect(boostChip(50, 2)).toBe('+50 boosted by 2 people');
		expect(boostChip(50, 1)).toBe('+50 boosted');
	});
});

describe('thanks in words', () => {
	it('counts people', () => {
		expect(thankedBy(1)).toBe('Thanked by 1 person');
		expect(thankedBy(2)).toBe('Thanked by 2 people');
	});

	it('never shortens the stand-in for a deleted account', () => {
		expect(shortName(FORMER_MEMBER)).toBe('A former member');
		expect(shortName('Ana Pereira')).toBe('Ana P.');
	});
});
