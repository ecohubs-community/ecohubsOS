/**
 * Writing CSV files that are safe to open in a spreadsheet.
 *
 * Much of what goes into an export was typed by members. A cell that starts
 * with `=`, `+`, `-` or `@` is run as a formula by Excel, Sheets and
 * LibreOffice, so such text gets a leading apostrophe. Numbers are passed as
 * numbers and stay numbers, negative ones included.
 */

export type Cell = string | number | null;

// Full-width forms too: some spreadsheets read them as their ASCII forms.
// `\s*` covers a leading tab, carriage return or line feed, and text that is
// trimmed on import.
const FORMULA_START = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/;

function cell(value: Cell): string {
	if (value === null) return '';
	if (typeof value === 'number') return String(value);
	const safe = FORMULA_START.test(value) ? `'${value}` : value;
	return `"${safe.replaceAll('"', '""')}"`;
}

/** A heading line and the rows. Starts with a byte order mark so Excel reads UTF-8. */
export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
	return '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(',') + '\r\n').join('');
}
