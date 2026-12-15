import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

/** The second line of a file with one text cell, without its line end. */
const cell = (value: string | number | null) => toCsv(['h'], [[value]]).split('\r\n')[1];

describe('toCsv', () => {
	it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\tx', '\rx', '＝1', '＋1', '－1', '＠x'])(
		'puts an apostrophe before %j',
		(value) => {
			expect(toCsv([], [[value]])).toContain(`"'${value}"`);
		}
	);

	it('also guards a formula after spaces and a leading line feed', () => {
		expect(cell('  =1+1')).toBe(`"'  =1+1"`);
		expect(toCsv([], [['\nx']])).toContain(`"'\nx"`);
	});

	it('leaves ordinary text alone', () => {
		expect(cell('Paint the gate - part 2 = done')).toBe('"Paint the gate - part 2 = done"');
		expect(cell('')).toBe('""');
	});

	it('keeps numbers as numbers, negative ones included', () => {
		expect(toCsv(['a', 'b'], [[-10, 1200]]).split('\r\n')[1]).toBe('-10,1200');
	});

	it('keeps commas, quotes and line breaks inside one cell', () => {
		expect(toCsv([], [['a, "b"\nc', 1]])).toContain('"a, ""b""\nc",1\r\n');
		expect(cell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
	});

	it('leaves an empty cell for null', () => {
		expect(toCsv(['a', 'b'], [[null, 'x']]).split('\r\n')[1]).toBe(',"x"');
	});

	it('starts with a byte order mark, then the heading', () => {
		expect(toCsv(['Date (UTC)', 'ECO'], [])).toBe('\uFEFF"Date (UTC)","ECO"\r\n');
	});
});
