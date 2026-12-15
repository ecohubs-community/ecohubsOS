import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';
import type { TransactionFilter, TransactionRow } from '$lib/transactions';

const none: TransactionFilter = { member: null, type: null, from: null, to: null };
const row = (over: Partial<TransactionRow> = {}): TransactionRow => ({
	id: 'l1',
	at: '2026-12-14T18:02:05.000Z',
	member: { id: 'ana', name: 'Ana Pereira', hasProfile: true },
	eco: 1200,
	xp: -10,
	kind: 'task_reward',
	reason: 'Paint the gate',
	taskId: 'gate',
	actor: 'Rita',
	...over
});

function data(over: Record<string, unknown> = {}) {
	const rows = [row()];
	return {
		filter: none,
		members: [
			{ id: 'ana', name: 'Ana Pereira' },
			{ id: 'ben', name: 'Ben' }
		],
		rows,
		totals: { count: rows.length, eco: 1200, xp: -10 },
		page: 1,
		pages: 1,
		...over
		// The layout's data is not used here.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any;
}
const show = (over: Record<string, unknown> = {}) => render(Page, { data: data(over) });

// Both layouts are in the page (styles aren't loaded here), so a line is looked
// up in the one under test.
const link = (name: string) => page.getByRole('link', { name, exact: true });
const tableLink = (name: string) => page.getByRole('table').getByRole('link', { name });
const cardLink = (name: string) => page.getByRole('listitem').getByRole('link', { name });

describe('transactions page', () => {
	it('shows a line with its links, signs, type, time and who caused it', async () => {
		show();
		await expect.element(tableLink('Ana Pereira')).toHaveAttribute('href', '/members/ana');
		await expect.element(tableLink('Paint the gate')).toHaveAttribute('href', '/tasks/gate');
		const cells = page.getByRole('row').nth(1);
		for (const text of ['Dec 14, 2026', '18:02:05', '+1,200', '−10', 'Task payment', 'Rita'])
			await expect.element(cells).toHaveTextContent(text);
	});

	it('shows the same on a phone, as a card', async () => {
		show();
		const card = page.getByRole('listitem');
		for (const text of ['+1,200 ECO', '−10 XP', 'Task payment · by Rita', 'Dec 14, 2026, 18:02:05'])
			await expect.element(card).toHaveTextContent(text);
		await expect.element(cardLink('Paint the gate')).toHaveAttribute('href', '/tasks/gate');
	});

	it('links neither a closed profile nor a reason without a task', async () => {
		const member = { id: 'ana', name: 'Ana Pereira', hasProfile: false };
		show({ rows: [row({ member, taskId: null })] });
		await expect.element(page.getByRole('cell', { name: 'Paint the gate' })).toBeVisible();
		await expect.element(link('Paint the gate')).not.toBeInTheDocument();
		await expect.element(link('Ana Pereira')).not.toBeInTheDocument();
	});

	it('fills the controls from the filter and keeps it for the file and the next page', async () => {
		const filter = { member: 'ben', type: 'thanks', from: '2026-12-01', to: '2026-12-14' };
		const query = '?member=ben&type=thanks&from=2026-12-01&to=2026-12-14';
		show({ filter, page: 2, pages: 3 });
		await expect.element(page.getByLabelText('Member')).toHaveValue('ben');
		await expect.element(page.getByLabelText('Type')).toHaveValue('thanks');
		await expect.element(page.getByLabelText('First day')).toHaveValue('2026-12-01');
		await expect.element(page.getByLabelText('Last day')).toHaveValue('2026-12-14');
		await expect
			.element(link('Download CSV'))
			.toHaveAttribute('href', `/api/admin/transactions/csv${query}`);
		await expect.element(link('Newer')).toHaveAttribute('href', `/org/transactions${query}`);
		await expect.element(link('Older')).toHaveAttribute('href', `/org/transactions${query}&page=3`);
		await expect.element(link('Clear')).toHaveAttribute('href', '/org/transactions');
	});

	it('drops a choice that was never applied when new data arrives', async () => {
		const { rerender } = show();
		const type = page.getByLabelText('Type');
		await type.selectOptions('thanks');
		await expect.element(type).toHaveValue('thanks');
		await rerender({ data: data() });
		await expect.element(type).toHaveValue('');
	});

	it('has no page links on a single page', async () => {
		show();
		await expect.element(page.getByRole('navigation')).not.toBeInTheDocument();
	});

	it('tells an empty ledger from a filter without matches', async () => {
		const empty = { rows: [], totals: { count: 0, eco: 0, xp: 0 } };
		const { rerender } = show(empty);
		await expect.element(page.getByText('There are no transactions yet.')).toBeVisible();
		await expect.element(link('Download CSV')).not.toBeInTheDocument();
		await rerender({ data: data({ ...empty, filter: { ...none, type: 'boost' } }) });
		await expect.element(page.getByText('No transactions match this filter.')).toBeVisible();
		await expect.element(link('Clear the filter')).toHaveAttribute('href', '/org/transactions');
	});
});
