import { describe, expect, it } from 'vitest';
import { importedTask, matchImportedXp, type ImportedRow } from './imported';

const T0 = Date.UTC(2026, 10, 3, 18, 0, 0);

let n = 0;
function row(over: Partial<ImportedRow> & { at?: number }): ImportedRow {
	const { at = 0, ...rest } = over;
	return {
		id: `r${++n}`,
		userId: 'ana',
		sourceType: 'offcoin_token_tx',
		eco: 0,
		xp: 0,
		reason: null,
		createdAt: new Date(T0 + at * 1000),
		...rest
	};
}
const pay = (eco: number, over: Parameters<typeof row>[0] = {}) =>
	row({ eco, reason: 'Task completed: abc', ...over });
const xp = (amount: number, over: Parameters<typeof row>[0] = {}) =>
	row({ xp: amount, sourceType: 'offcoin_xp_tx', reason: 'API: addXp', ...over });

describe('importedTask', () => {
	it.each([
		['Task completed: abc-1', 'Task completed'],
		['Task completed (dispute resolved): abc-1', 'Task completed (dispute resolved)'],
		['Released task: abc-1', 'Released task'],
		['Abandoned task: abc-1', 'Abandoned task'],
		['Task taken over: abc-1', 'Task taken over']
	])('reads the id in %j', (reason, phrase) => {
		expect(importedTask(reason)).toEqual({ phrase, puckstackId: 'abc-1' });
	});

	it.each([
		null,
		'',
		'API: addXp',
		'Quest completed bonus: Garden',
		'Task completed:',
		'Task completed: two words',
		'My Task completed: abc'
	])('finds none in %j', (reason) => {
		expect(importedTask(reason)).toBeNull();
	});
});

describe('matchImportedXp', () => {
	/** Each XP row with the payment it got, in the order given. */
	function matched(rows: ImportedRow[]) {
		const found = matchImportedXp(rows);
		return rows.filter((r) => r.xp > 0).map((r) => found.get(r.id)?.id ?? null);
	}

	it('pairs an XP row with the one payment that fits, before or after it', () => {
		const p = pay(100);
		expect(matched([p, xp(150, { at: 1 })])).toEqual([p.id]);
		expect(matched([p, xp(150, { at: -2 })])).toEqual([p.id]);
	});

	it('rounds as the payout did', () => {
		const p = pay(475);
		expect(matched([p, xp(713)])).toEqual([p.id]);
	});

	it('pairs with a quest bonus and a dispute payment', () => {
		const bonus = pay(40, { reason: 'Quest completed bonus: Garden' });
		const dispute = pay(80, { reason: 'Task completed (dispute resolved): abc' });
		expect(matched([bonus, dispute, xp(60), xp(120)])).toEqual([bonus.id, dispute.id]);
	});

	it('tells two payments in one second apart by amount', () => {
		const a = pay(100);
		const b = pay(50);
		expect(matched([a, b, xp(75), xp(150)])).toEqual([b.id, a.id]);
	});

	it('does not guess between two equal payments', () => {
		expect(matched([pay(100), pay(100), xp(150), xp(150)])).toEqual([null, null]);
		expect(matched([pay(100), pay(100), xp(150)])).toEqual([null]);
	});

	it('does not give one payment to two XP rows', () => {
		expect(matched([pay(100), xp(150), xp(150, { at: 2 })])).toEqual([null, null]);
	});

	it.each([
		['3 seconds away', pay(100, { at: 3 })],
		['another amount', pay(99)],
		['another member', pay(100, { userId: 'ben' })],
		['a penalty', pay(-100, { reason: 'Released task: abc' })],
		['a reward with its own words', pay(100, { reason: 'Weekly meeting' })]
	])('finds nothing when the only ECO row is %s', (_, payment) => {
		expect(matched([payment, xp(150)])).toEqual([null]);
	});

	it('leaves XP rows alone that have a reason', () => {
		expect(matched([pay(100), xp(150, { reason: 'Weekly meeting' })])).toEqual([null]);
	});
});
