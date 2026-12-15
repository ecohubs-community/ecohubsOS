import { page, userEvent } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MarkdownField from './MarkdownField.svelte';

const box = () => page.getByLabelText('What needs doing').element() as HTMLTextAreaElement;

function select(start: number, end: number) {
	box().focus();
	box().setSelectionRange(start, end);
}

describe('MarkdownField', () => {
	it('makes the selection bold', async () => {
		render(MarkdownField, { id: 'd', label: 'What needs doing', value: 'Fix the links' });
		select(4, 9);
		await page.getByRole('button', { name: 'Bold' }).click();
		await expect.element(page.getByLabelText('What needs doing')).toHaveValue('Fix **the l**inks');
	});

	it('turns lines into a list, and back', async () => {
		render(MarkdownField, { id: 'd', label: 'What needs doing', value: 'Buses\nBeds' });
		select(0, 10);
		await page.getByRole('button', { name: 'List' }).click();
		await expect.element(page.getByLabelText('What needs doing')).toHaveValue('- Buses\n- Beds');
		select(0, box().value.length);
		await page.getByRole('button', { name: 'List' }).click();
		await expect.element(page.getByLabelText('What needs doing')).toHaveValue('Buses\nBeds');
	});

	it('wraps the selection in a link with the address selected', async () => {
		render(MarkdownField, { id: 'd', label: 'What needs doing', value: 'See the plan' });
		select(8, 12);
		await page.getByRole('button', { name: 'Link' }).click();
		await expect
			.element(page.getByLabelText('What needs doing'))
			.toHaveValue('See the [plan](https://)');
		expect(box().value.slice(box().selectionStart, box().selectionEnd)).toBe('https://');
		await userEvent.keyboard('https://example.org');
		await expect
			.element(page.getByLabelText('What needs doing'))
			.toHaveValue('See the [plan](https://example.org)');
	});

	it('shows an error and ties it to the field', async () => {
		render(MarkdownField, { id: 'd', label: 'What needs doing', error: 'Say what needs doing.' });
		await expect
			.element(page.getByLabelText('What needs doing'))
			.toHaveAttribute('aria-invalid', 'true');
		await expect.element(page.getByText('Say what needs doing.')).toBeVisible();
	});
});
