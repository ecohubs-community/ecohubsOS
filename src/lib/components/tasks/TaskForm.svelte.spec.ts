import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TaskForm from './TaskForm.svelte';

const COUNTS = { everyone: 34, some_experience: 20, experienced: 9, steward: 3, admin: 1 };

function form(props: Record<string, unknown> = {}) {
	const onsave = vi.fn(async (payload: Record<string, unknown>) => (void payload, null));
	render(TaskForm, { audienceCounts: COUNTS, onsave, ...props });
	return onsave;
}

async function pickSize(name: RegExp, nth = 0) {
	await page.getByRole('combobox', { name: 'Size' }).nth(nth).click();
	await page.getByRole('option', { name }).click();
}

describe('TaskForm', () => {
	it('asks for a size before posting', async () => {
		const onsave = form();
		await userEvent.fill(page.getByLabelText('Title'), 'Fix the broken links');
		await userEvent.fill(
			page.getByLabelText('What needs doing'),
			'Three links on the Learn page lead nowhere.'
		);
		await userEvent.fill(page.getByLabelText('Done when'), 'All links work.');
		await page.getByRole('button', { name: 'Post the task' }).click();
		await expect.element(page.getByText('Pick a size. It sets what the task pays.')).toBeVisible();
		expect(onsave).not.toHaveBeenCalled();

		await pickSize(/Trivial/);
		await expect
			.element(page.getByLabelText('What it pays').getByText('30 ECO · 45 XP'))
			.toBeVisible();
		await expect
			.element(page.getByText('Finished within 7 days: 38 ECO. Late: 27 ECO.'))
			.toBeVisible();
		await page.getByRole('button', { name: 'Post the task' }).click();
		expect(onsave).toHaveBeenCalledWith(
			expect.objectContaining({ title: 'Fix the broken links', size: 'trivial' })
		);
	});

	it('turns into a task with steps, and drops a link when steps are reordered', async () => {
		const onsave = form({ canPostSteps: true });
		await userEvent.fill(page.getByLabelText('Title'), 'Write the checklist');
		await page.getByRole('button', { name: '+ Add a step' }).click();
		await page.getByRole('button', { name: '+ Add another step' }).click();
		// Step 3 is open; tick both earlier steps.
		await page.getByRole('checkbox', { name: /Step 1/ }).click();
		await page.getByRole('checkbox', { name: /Step 2/ }).click();
		await expect
			.element(page.getByText('Nobody can take this step until all of those are done.'))
			.toBeVisible();

		await page.getByRole('button', { name: 'Move step 3 up' }).click();
		// Now it is step 2: only step 1 can come before it.
		await expect.element(page.getByRole('checkbox', { name: /Step 1/ })).toBeChecked();
		expect(page.getByRole('checkbox', { name: /Step 2/ }).query()).toBeNull();
		await expect
			.element(page.getByRole('button', { name: /Post the task and its 3 steps/ }))
			.toBeVisible();

		await page.getByRole('button', { name: /Post the task and its 3 steps/ }).click();
		expect(onsave).not.toHaveBeenCalled();
		await expect
			.element(page.getByText('Give the whole task a title of at least 4 characters.'))
			.toBeVisible();
	});

	it('keeps the size fixed when editing a task someone holds', async () => {
		const onsave = form({
			mode: 'edit',
			sizeLocked: true,
			initial: {
				title: 'Fix the broken links',
				descriptionMd: 'Three links on the Learn page lead nowhere.',
				deliverable: 'All links work.',
				size: 'easy',
				whoCanTake: 'everyone'
			}
		});
		await expect.element(page.getByRole('combobox', { name: 'Size' })).toBeDisabled();
		await page.getByRole('button', { name: 'Save changes' }).click();
		expect(onsave).toHaveBeenCalledOnce();
		expect(onsave.mock.calls[0][0]).not.toHaveProperty('size');
	});
});
