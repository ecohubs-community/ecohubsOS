import { describe, expect, it } from 'vitest';
import { LEDGER_KINDS } from '$lib/server/db/schema';
import {
	KINDS,
	filterQuery,
	isFiltered,
	isKind,
	signed,
	transactionDay,
	transactionTime,
	type TransactionFilter
} from './transactions';

const none: TransactionFilter = { member: null, type: null, from: null, to: null };

describe('transaction words', () => {
	it('names every ledger kind', () => {
		expect([...KINDS].sort()).toEqual([...LEDGER_KINDS].sort());
		expect(isKind('thanks')).toBe(true);
		expect(isKind('toString')).toBe(false);
	});

	it('shows the sign of an amount', () => {
		expect([1200, -10, 0].map(signed)).toEqual(['+1,200', '−10', '0']);
	});

	it('shows the day and time in UTC', () => {
		expect(transactionDay('2026-12-14T23:59:59.000Z')).toBe('Dec 14, 2026');
		expect(transactionTime('2026-12-14T23:59:59.000Z')).toBe('23:59:59');
	});
});

describe('filterQuery', () => {
	it('is empty without a filter on page 1', () => {
		expect(filterQuery(none)).toBe('');
		expect(isFiltered(none)).toBe(false);
	});

	it('carries what is set, and the page after the first', () => {
		const filter: TransactionFilter = { ...none, type: 'thanks', to: '2026-12-14' };
		expect(filterQuery(filter)).toBe('?type=thanks&to=2026-12-14');
		expect(filterQuery(filter, 3)).toBe('?type=thanks&to=2026-12-14&page=3');
		expect(isFiltered(filter)).toBe(true);
	});
});
