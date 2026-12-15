import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

const nav = vi.hoisted(() => ({ invalidateAll: vi.fn(async () => {}) }));
vi.mock('$app/navigation', () => nav);

import ThanksForm from './ThanksForm.svelte';

const JONAS = { id: 'jonas', name: 'Jonas Keller' };
const PEOPLE = [
	{ id: 'jonas', name: 'Jonas Keller', description: 'Member · Lisbon' },
	{ id: 'lea', name: 'Lea Brandt', description: 'Steward' }
];
const PLENTY = { eco: 410, leftToday: 100 };

const fetchMock = vi.fn<typeof fetch>();
const ok = () => new Response(JSON.stringify({ id: 'x' }), { status: 200 });
const sent = (call = 0) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body));

const note = () => page.getByRole('textbox');
const amount = (name: string) => page.getByRole('button', { name, exact: true });
const send = () => page.getByRole('button', { name: /^Send thanks/ });

function show(props: Record<string, unknown> = {}) {
	const onclose = vi.fn();
	render(ThanksForm, { to: JONAS, giving: PLENTY, onclose, ...props });
	return onclose;
}

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('ThanksForm', () => {
	it('says what everyone sees, with and without ECO', async () => {
		show();
		await expect
			.element(page.getByText(/your name, Jonas’s name, the note and that no ECO was added\./))
			.toBeVisible();
		await expect.element(send()).toHaveTextContent('Send thanks');
		await amount('25 ECO').click();
		await expect.element(page.getByText(/the note and the 25 ECO\./)).toBeVisible();
		await expect
			.element(page.getByText('From your 410 ECO, so you would have 385 left.', { exact: false }))
			.toBeVisible();
		await expect.element(send()).toHaveTextContent('Send thanks and 25 ECO');
	});

	it('needs a note, counts it, then sends and closes', async () => {
		fetchMock.mockResolvedValue(ok());
		const onclose = show({ task: { id: 't1', title: 'Plan the stay' } });
		await expect.element(page.getByText('For “Plan the stay”')).toBeVisible();
		await expect.element(send()).toBeDisabled();
		await userEvent.fill(note(), 'Great maps.');
		await expect.element(page.getByText('11 / 280')).toBeVisible();
		await amount('50 ECO').click();
		await send().click();
		await vi.waitFor(() => expect(onclose).toHaveBeenCalledOnce());
		expect(fetchMock.mock.calls[0][0]).toBe('/api/thanks');
		expect(sent()).toEqual({
			toUserId: 'jonas',
			note: 'Great maps.',
			eco: 50,
			taskId: 't1',
			key: expect.any(String)
		});
		expect(nav.invalidateAll).toHaveBeenCalled();
	});

	it('turns off amounts past the balance or the limit for the day', async () => {
		show({ giving: { eco: 30, leftToday: 100 } });
		await expect.element(amount('25 ECO')).toBeEnabled();
		await expect.element(amount('50 ECO')).toBeDisabled();
	});

	it('says how much of the day is left', async () => {
		show({ giving: { eco: 410, leftToday: 10 } });
		await expect.element(page.getByText(/You can send 10 ECO more today\./)).toBeVisible();
		await expect.element(amount('10 ECO')).toBeEnabled();
		await expect.element(amount('25 ECO')).toBeDisabled();
		await expect.element(amount('None')).toBeEnabled();
	});

	it('shows a refusal, stays open and keeps the note', async () => {
		fetchMock.mockResolvedValue(
			new Response(JSON.stringify({ message: 'You have 10 ECO.' }), { status: 409 })
		);
		const onclose = show();
		await userEvent.fill(note(), 'Great maps.');
		await send().click();
		await expect.element(page.getByRole('alert')).toHaveTextContent('You have 10 ECO.');
		await expect.element(note()).toHaveValue('Great maps.');
		expect(onclose).not.toHaveBeenCalled();
	});

	it('closes once it went through, even when the page cannot refresh', async () => {
		fetchMock.mockResolvedValue(ok());
		let refreshed = () => {};
		nav.invalidateAll.mockReturnValueOnce(new Promise<void>((done) => (refreshed = done)));
		const onclose = show();
		await userEvent.fill(note(), 'Great maps.');
		await send().click();
		await vi.waitFor(() => expect(onclose).toHaveBeenCalledOnce());
		refreshed();
	});

	it('sends the same key again after a lost answer', async () => {
		fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(ok());
		const onclose = show();
		await userEvent.fill(note(), 'Great maps.');
		await send().click();
		await expect.element(page.getByRole('alert')).toHaveTextContent(/only goes through once/);
		await send().click();
		await vi.waitFor(() => expect(onclose).toHaveBeenCalled());
		expect(sent(1).key).toBe(sent(0).key);
	});

	it('asks who to thank when nobody is given', async () => {
		fetchMock.mockResolvedValue(ok());
		const onclose = show({ to: null, people: PEOPLE });
		await userEvent.fill(note(), 'Thank you.');
		await expect.element(send()).toBeDisabled();
		const picker = page.getByRole('combobox', { name: 'Who do you want to thank?' });
		await picker.click();
		// Escape closes the list, not the form.
		await userEvent.keyboard('{Escape}');
		await expect.element(page.getByRole('dialog')).toBeVisible();
		expect(onclose).not.toHaveBeenCalled();
		await picker.click();
		await page.getByRole('option', { name: /Lea Brandt/ }).click();
		await expect.element(page.getByText('What are you thanking Lea for?')).toBeVisible();
		await send().click();
		await vi.waitFor(() => expect(onclose).toHaveBeenCalled());
		expect(sent()).toMatchObject({ toUserId: 'lea', eco: 0, taskId: null });
	});

	it('closes on Cancel and on Escape without sending', async () => {
		const first = show();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
		const second = show();
		await userEvent.keyboard('{Escape}');
		await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
