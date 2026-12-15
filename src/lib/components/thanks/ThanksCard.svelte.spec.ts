import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

const nav = vi.hoisted(() => ({ invalidateAll: vi.fn(async () => {}) }));
vi.mock('$app/navigation', () => nav);

import ThanksCard from './ThanksCard.svelte';
import type { ThanksView } from '$lib/thanks';

const NOW = new Date('2026-12-16T15:00:00Z');
const thanks = (over: Partial<ThanksView> = {}): ThanksView => ({
	id: 'th1',
	from: 'Ana Pereira',
	to: 'Jonas Keller',
	note: 'For the <b>maps</b> & **all**.',
	eco: 25,
	task: { id: 't1', title: 'Plan the stay' },
	createdAt: '2026-12-16T08:00:00Z',
	...over
});

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
	fetchMock.mockReset();
	nav.invalidateAll.mockClear();
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const hideLink = () => page.getByRole('button', { name: 'Hide', exact: true });

describe('ThanksCard', () => {
	it('names both, shows the note as typed, the task, the day and the amount', async () => {
		render(ThanksCard, { thanks: thanks(), now: NOW });
		await expect.element(page.getByText('Ana P. thanked Jonas K.')).toBeVisible();
		await expect.element(page.getByText('“For the <b>maps</b> & **all**.”')).toBeVisible();
		await expect
			.element(page.getByRole('link', { name: 'Plan the stay' }))
			.toHaveAttribute('href', '/tasks/t1');
		await expect.element(page.getByText('Today')).toBeVisible();
		await expect.element(page.getByText('+25 ECO')).toBeVisible();
	});

	it('leaves out an amount of 0, and has no Hide for members', async () => {
		render(ThanksCard, {
			thanks: thanks({ eco: 0, createdAt: '2026-12-11T08:00:00Z' }),
			now: NOW
		});
		await expect.element(page.getByText('Dec 11')).toBeVisible();
		expect(page.getByText(/ECO/).query()).toBeNull();
		expect(hideLink().query()).toBeNull();
	});

	it('asks a steward once, says what stays, then hides it', async () => {
		fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
		render(ThanksCard, { thanks: thanks(), now: NOW, canHide: true });
		await hideLink().click();
		await expect.element(page.getByText(/The ECO stays where it went\./)).toBeVisible();
		await expect.element(page.getByText(/Delete it there too if it needs to go\./)).toBeVisible();
		expect(fetchMock).not.toHaveBeenCalled();
		await page.getByRole('button', { name: 'Hide it' }).click();
		await vi.waitFor(() => expect(nav.invalidateAll).toHaveBeenCalled());
		expect(fetchMock.mock.calls[0][0]).toBe('/api/thanks/th1/hide');
	});

	it('goes back without hiding', async () => {
		render(ThanksCard, { thanks: thanks(), now: NOW, canHide: true });
		await hideLink().click();
		await page.getByRole('button', { name: 'Back' }).click();
		await expect.element(hideLink()).toBeVisible();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
