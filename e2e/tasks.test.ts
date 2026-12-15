/**
 * The task board end to end: a task with two steps, step 1 taken, sent in and
 * checked, and step 2 then free to take.
 *
 * Opt-in, because it can't log in through Authentik: it runs against a dev
 * server on a scratch database seeded by `scripts/e2e-tasks-setup.ts`.
 *
 *     E2E_TASKS=1 pnpm test:e2e
 *
 * The config builds the database, the sessions and the server; see
 * `playwright.config.ts`.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { join } from 'node:path';

const AUTH = process.env.E2E_TASKS_AUTH ?? '';

async function as(browser: Browser, who: 'poster' | 'taker' | 'reviewer'): Promise<Page> {
	const context = await browser.newContext({ storageState: join(AUTH, `${who}.json`) });
	return context.newPage();
}

/** Open a page and wait until it has hydrated (the dev server compiles on first visit). */
async function open(page: Page, url: string) {
	await page.goto(url);
	await page.waitForLoadState('networkidle');
}

async function pickSize(page: Page, name: RegExp) {
	await page.getByRole('combobox', { name: 'Size' }).click();
	await page.getByRole('option', { name }).click();
}

test('a task with two steps: take, send in, check, and the next step opens', async ({
	browser
}) => {
	test.setTimeout(120_000);
	// The poster writes the first step, then turns it into a task with steps.
	const poster = await as(browser, 'poster');
	await open(poster, '/tasks/new');
	await poster.getByLabel('Title', { exact: true }).fill('Collect the welcome photos');
	await poster
		.getByLabel('What needs doing')
		.fill('Ask the three hubs for two photos each of their common space.');
	await poster.getByLabel('Done when').fill('Six photos are in the shared folder.');
	await pickSize(poster, /Easy/);
	await poster.getByRole('button', { name: '+ Add a step' }).click();

	await poster.getByLabel('Title of the whole task').fill('Make the welcome pack');
	await poster.getByLabel('Title', { exact: true }).fill('Lay out the welcome pack');
	await poster
		.getByLabel('What needs doing')
		.fill('Put the photos and the house rules into the welcome pack template.');
	await poster.getByLabel('Done when').fill('The pack is a PDF in the shared folder.');
	await pickSize(poster, /Medium/);
	await poster.getByRole('checkbox', { name: /Step 1/ }).check();
	await poster.getByRole('button', { name: 'Post the task and its 2 steps' }).click();

	await expect(poster).toHaveURL(/\/tasks\/[0-9a-f]{8}-[0-9a-f-]{27}$/);
	const stepOne = poster.url();
	await expect(poster.getByRole('heading', { name: 'Collect the welcome photos' })).toBeVisible();

	// The taker takes step 1 and sends it in.
	const taker = await as(browser, 'taker');
	await open(taker, stepOne);
	await taker.getByRole('button', { name: "I'll do it" }).click();
	await expect(taker.getByText("You're on it").first()).toBeVisible();
	await taker.getByRole('button', { name: "I'm done, here's what I did" }).click();
	await taker
		.getByLabel('What did you do?')
		.fill('All six photos are in the folder, two from each hub.');
	await taker.getByRole('button', { name: 'Send it in' }).click();
	await expect(taker.getByText('Waiting for a check').first()).toBeVisible();

	// A steward checks it.
	const reviewer = await as(browser, 'reviewer');
	await open(reviewer, stepOne);
	await reviewer.getByRole('button', { name: 'Looks good' }).click();
	await expect(reviewer.getByText('Done', { exact: true }).first()).toBeVisible();

	// Step 2 is now free to take.
	await open(taker, '/tasks');
	await expect(taker.getByText('Lay out the welcome pack')).toBeVisible();
	await taker.getByText('Lay out the welcome pack').click();
	await taker.waitForLoadState('networkidle');
	await expect(taker.getByRole('button', { name: "I'll do it" })).toBeVisible();
});
