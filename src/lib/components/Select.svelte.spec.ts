import { page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Select, { type SelectOption } from './Select.svelte';
import { TASK_SIZES, formatReward, type TaskSize } from '$lib/tasks/sizes';

const SIZES: SelectOption<TaskSize>[] = TASK_SIZES.map((s) => ({
	value: s.id,
	label: s.label,
	description: s.description,
	detail: formatReward(s.eco, s.xp)
}));

// Who can work on it: two names start with "E", two contain spaces.
const WHO: SelectOption[] = [
	{ value: 'everyone', label: 'Everyone', description: 'Anyone, including people who just joined' },
	{ value: 'level1', label: 'Some experience', description: 'Level 1 and up' },
	{ value: 'level2', label: 'Experienced Member', description: 'Level 2 and up' },
	{ value: 'steward', label: 'A steward', description: 'Only stewards can take this' },
	{ value: 'admin', label: 'An admin', description: 'For work that needs server access' }
];

const combobox = () => page.getByRole('combobox');
const listbox = () => document.querySelector<HTMLElement>('[role="listbox"]')!;
const option = (name: RegExp) => page.getByRole('option', { name });

/** Text of the option the keys are on, or null when the list is closed. */
function highlighted(): string | null {
	const id = combobox().element().getAttribute('aria-activedescendant');
	return id ? (document.getElementById(id)?.textContent?.trim() ?? null) : null;
}

/** Focus the button without clicking it, as a Tab would. */
function focusButton() {
	(combobox().element() as HTMLElement).focus();
}

/**
 * Type-ahead groups keys typed within half a second. Freezing `Date` makes a
 * slow machine type "instantly", so these cases can't flake under load.
 */
function freezeClock() {
	vi.useFakeTimers({ toFake: ['Date'] });
}

afterEach(() => {
	vi.useRealTimers();
	document.querySelectorAll('[data-test-extra]').forEach((el) => el.remove());
});

describe('Select, closed', () => {
	it('shows the placeholder when nothing is picked', async () => {
		render(Select, { options: SIZES, label: 'Size', placeholder: 'Pick a size' });

		await expect.element(combobox()).toHaveTextContent('Pick a size');
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		expect(listbox().hidden).toBe(true);
	});

	it('shows the chosen option with its description and reward', async () => {
		render(Select, { options: SIZES, label: 'Size', value: 'medium' });

		await expect
			.element(combobox())
			.toHaveTextContent('Medium · One to four hours 250 ECO · 375 XP');
	});

	it('shows only the name when compact', async () => {
		render(Select, {
			options: WHO.map((o) => ({ ...o, detail: '34 people' })),
			label: 'Who can work on it',
			value: 'everyone',
			compact: true
		});

		await expect.element(combobox()).toHaveTextContent(/^Everyone$/);
	});

	it('treats a value no option has as nothing picked', async () => {
		render(Select, {
			options: SIZES,
			label: 'Size',
			placeholder: 'Pick a size',
			value: 'huge' as TaskSize
		});

		await expect.element(combobox()).toHaveTextContent('Pick a size');
		await combobox().click();
		for (const el of document.querySelectorAll('[role="option"]')) {
			expect(el.getAttribute('aria-selected')).toBe('false');
		}
	});
});

describe('Select, with the pointer', () => {
	it('opens on the chosen option and picks another', async () => {
		const onchange = vi.fn();
		render(Select, { options: SIZES, label: 'Size', value: 'medium', onchange });

		await combobox().click();
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'true');
		expect(highlighted()).toMatch(/^Medium/);
		await expect.element(option(/^Medium/)).toHaveAttribute('aria-selected', 'true');

		await option(/^Hard/).click();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		await expect.element(combobox()).toHaveTextContent('Hard · Four to eight hours');
		await expect.element(combobox()).toHaveFocus();
		expect(onchange).toHaveBeenCalledExactlyOnceWith('hard');
	});

	it('does not call onchange when the chosen option is picked again', async () => {
		const onchange = vi.fn();
		render(Select, { options: SIZES, label: 'Size', value: 'easy', onchange });

		await combobox().click();
		await option(/^Easy/).click();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		expect(onchange).not.toHaveBeenCalled();
	});

	it('closes without a change on a click outside', async () => {
		const outside = document.createElement('button');
		outside.textContent = 'Outside';
		outside.dataset.testExtra = '';
		document.body.append(outside);
		const onchange = vi.fn();
		render(Select, { options: SIZES, label: 'Size', value: 'medium', onchange });

		await combobox().click();
		await page.getByRole('button', { name: 'Outside' }).click();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		await expect.element(combobox()).toHaveTextContent('Medium');
		expect(onchange).not.toHaveBeenCalled();
	});

	it('moves the highlight with the pointer', async () => {
		render(Select, { options: SIZES, label: 'Size' });

		await combobox().click();
		await option(/^Hard/).hover();

		expect(highlighted()).toMatch(/^Hard/);
	});

	it('ignores a click on a disabled option', async () => {
		const onchange = vi.fn();
		const options = WHO.map((o) => (o.value === 'admin' ? { ...o, disabled: true } : o));
		render(Select, { options, label: 'Who can work on it', value: 'everyone', onchange });

		await combobox().click();
		await expect.element(option(/^An admin/)).toHaveAttribute('aria-disabled', 'true');
		// Playwright refuses to click an aria-disabled element; a real click still lands.
		(option(/^An admin/).element() as HTMLElement).click();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'true');
		await expect.element(combobox()).toHaveTextContent('Everyone');
		expect(onchange).not.toHaveBeenCalled();
	});

	it('is disabled as a whole', async () => {
		render(Select, { options: SIZES, label: 'Size', disabled: true });

		await expect.element(combobox()).toBeDisabled();
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
	});

	it('closes and ignores clicks when disabled while open', async () => {
		const onchange = vi.fn();
		const { rerender } = render(Select, {
			options: SIZES,
			label: 'Size',
			value: 'medium',
			onchange
		});

		await combobox().click();
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'true');
		const hard = option(/^Hard/).element() as HTMLElement;

		await rerender({ disabled: true });

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		expect(listbox().hidden).toBe(true);
		hard.click();
		await expect.element(combobox()).toHaveTextContent('Medium');
		expect(onchange).not.toHaveBeenCalled();

		// Enabling it again doesn't bring the old list back.
		await rerender({ disabled: false });
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
	});

	it('opens from a click on its label', async () => {
		render(Select, { options: SIZES, label: 'Size' });

		await page.getByText('Size', { exact: true }).click();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'true');
	});

	it('does not open with no options', async () => {
		render(Select, { options: [], label: 'Size' });

		await combobox().click();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
	});
});

describe('Select, with the keyboard', () => {
	it('opens with Down, moves, and picks with Enter', async () => {
		const onchange = vi.fn();
		render(Select, { options: SIZES, label: 'Size', onchange });
		focusButton();

		await userEvent.keyboard('{ArrowDown}');
		expect(highlighted()).toMatch(/^Trivial/);
		await userEvent.keyboard('{ArrowDown}{Enter}');

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		await expect.element(combobox()).toHaveTextContent('Easy');
		expect(onchange).toHaveBeenCalledExactlyOnceWith('easy');
	});

	it('stops at the ends and jumps with Home and End', async () => {
		render(Select, { options: SIZES, label: 'Size' });
		focusButton();

		await userEvent.keyboard('{End}');
		expect(highlighted()).toMatch(/^Hard/);
		await userEvent.keyboard('{ArrowDown}');
		expect(highlighted()).toMatch(/^Hard/);
		await userEvent.keyboard('{Home}');
		expect(highlighted()).toMatch(/^Trivial/);
		await userEvent.keyboard('{ArrowUp}');
		expect(highlighted()).toMatch(/^Trivial/);
	});

	it('picks with Space and with Alt+Up', async () => {
		render(Select, { options: SIZES, label: 'Size' });
		focusButton();

		await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown} ');
		await expect.element(combobox()).toHaveTextContent('Medium');

		await userEvent.keyboard('{ArrowDown}{ArrowDown}{Alt>}{ArrowUp}{/Alt}');
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		await expect.element(combobox()).toHaveTextContent('Hard');
	});

	it('keeps the old value on Escape', async () => {
		const onchange = vi.fn();
		render(Select, { options: SIZES, label: 'Size', value: 'medium', onchange });
		focusButton();

		await userEvent.keyboard('{ArrowDown}{ArrowDown}');
		expect(highlighted()).toMatch(/^Hard/);
		await userEvent.keyboard('{Escape}');

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		await expect.element(combobox()).toHaveTextContent('Medium');
		expect(onchange).not.toHaveBeenCalled();
	});

	it('keeps the old value on Tab', async () => {
		render(Select, { options: SIZES, label: 'Size', value: 'medium' });
		focusButton();

		await userEvent.keyboard('{ArrowDown}{ArrowDown}');
		await userEvent.tab();

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'false');
		await expect.element(combobox()).toHaveTextContent('Medium');
	});

	it('jumps to a name by its first letter, opening the list', async () => {
		render(Select, { options: SIZES, label: 'Size' });
		focusButton();

		await userEvent.keyboard('h');

		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'true');
		expect(highlighted()).toMatch(/^Hard/);
	});

	it('cycles through names when the same letter is typed again', async () => {
		freezeClock();
		render(Select, { options: WHO, label: 'Who can work on it' });
		focusButton();

		await userEvent.keyboard('e');
		expect(highlighted()).toMatch(/^Everyone/);
		await userEvent.keyboard('e');
		expect(highlighted()).toMatch(/^Experienced Member/);
	});

	it('treats Space as part of a search being typed', async () => {
		const onchange = vi.fn();
		freezeClock();
		render(Select, { options: WHO, label: 'Who can work on it', value: 'everyone', onchange });
		await combobox().click();

		await userEvent.keyboard('a s');

		expect(highlighted()).toMatch(/^A steward/);
		await expect.element(combobox()).toHaveAttribute('aria-expanded', 'true');
		expect(onchange).not.toHaveBeenCalled();
	});

	it('skips disabled options with the keys and type-ahead', async () => {
		freezeClock();
		const options = WHO.map((o) => (o.value === 'level1' ? { ...o, disabled: true } : o));
		render(Select, { options, label: 'Who can work on it' });
		focusButton();

		await userEvent.keyboard('{ArrowDown}');
		expect(highlighted()).toMatch(/^Everyone/);
		await userEvent.keyboard('{ArrowDown}');
		expect(highlighted()).toMatch(/^Experienced Member/);

		vi.setSystemTime(Date.now() + 600); // let the type-ahead buffer lapse
		await userEvent.keyboard('s');
		expect(highlighted()).toMatch(/^Experienced Member/);
	});
});

describe('Select, ARIA and forms', () => {
	it('is named by its label and wires the list', async () => {
		render(Select, { options: SIZES, label: 'Size' });

		await expect.element(combobox()).toHaveAccessibleName('Size');
		await expect.element(combobox()).toHaveAttribute('aria-haspopup', 'listbox');
		expect(combobox().element().getAttribute('aria-controls')).toBe(listbox().id);
		expect(listbox().getAttribute('aria-labelledby')).toBe(
			combobox().element().getAttribute('aria-labelledby')
		);
		expect(combobox().element().hasAttribute('aria-activedescendant')).toBe(false);
	});

	it('drops the highlight when the options shrink under it', async () => {
		const { rerender } = render(Select, { options: SIZES, label: 'Size' });
		focusButton();
		await userEvent.keyboard('{End}');
		expect(highlighted()).toMatch(/^Hard/);

		await rerender({ options: SIZES.slice(0, 2) });

		await expect.element(combobox()).not.toHaveAttribute('aria-activedescendant');
		await userEvent.keyboard('{Enter}');
		await expect.element(combobox()).toHaveTextContent('Pick one');
	});

	it('announces the error and the hint with the field', async () => {
		render(Select, {
			options: SIZES,
			label: 'Size',
			hint: 'Not sure? Pick by how long it would take you.',
			error: 'Pick a size. It sets what the task pays.'
		});

		await expect.element(combobox()).toHaveAttribute('aria-invalid', 'true');
		await expect
			.element(combobox())
			.toHaveAccessibleDescription(
				'Pick a size. It sets what the task pays. Not sure? Pick by how long it would take you.'
			);
	});

	it('is not marked invalid without an error', async () => {
		render(Select, { options: SIZES, label: 'Size' });

		await expect.element(combobox()).not.toHaveAttribute('aria-invalid');
	});

	it('carries the value in a plain form post', async () => {
		const form = document.createElement('form');
		form.dataset.testExtra = '';
		document.body.append(form);
		render(Select, { target: form, props: { options: SIZES, label: 'Size', name: 'size' } });

		expect(new FormData(form).get('size')).toBe('');
		await combobox().click();
		await option(/^Easy/).click();

		await expect.element(combobox()).toHaveTextContent('Easy');
		expect(new FormData(form).get('size')).toBe('easy');
	});
});
