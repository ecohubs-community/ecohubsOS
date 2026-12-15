import { page, userEvent } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ActionBox from './ActionBox.svelte';
import { situationFor } from '$lib/tasks/situation';
import { JONAS, LEA, NOW, at, detail, me, person } from '$lib/tasks/test/fixtures';
import type { TaskAction } from '$lib/tasks/actions';
import type { TaskDetail } from '$lib/tasks/view';

function show(
	task: TaskDetail,
	opts: { steward?: boolean; viewer?: typeof me; eco?: number } = {}
) {
	const onaction = vi.fn(
		async (action: TaskAction, body?: Record<string, string | number>) => (
			void [action, body],
			true
		)
	);
	const situation = situationFor(task, opts.viewer ?? me, NOW);
	render(ActionBox, {
		situation,
		task,
		steward: opts.steward ?? false,
		eco: opts.eco ?? 0,
		onaction
	});
	return onaction;
}

describe('ActionBox', () => {
	it('offers a free task with what finishing on time pays', async () => {
		const onaction = show(detail({}, ['take']));
		await expect.element(page.getByText('Up for it?')).toBeVisible();
		await expect.element(page.getByText('+100 ECO · 150 XP')).toBeVisible();
		await page.getByRole('button', { name: "I'll do it" }).click();
		expect(onaction).toHaveBeenCalledWith('take');
	});

	it('shows a trial member a late task with no takeover button', async () => {
		show(
			detail({
				state: 'overdue',
				assignee: JONAS,
				takenAt: at(-9),
				dueAt: at(-2),
				blocked: 'trial_late'
			}),
			{ viewer: { ...me, role: 'trial', level: 0, xp: 30 } }
		);
		await expect.element(page.getByText('Jonas is running late')).toBeVisible();
		await expect.element(page.getByText(/Finish one task of your own/)).toBeVisible();
		expect(page.getByRole('button', { name: 'Can I take over?' }).query()).toBeNull();
	});

	it('needs a note before asking for changes', async () => {
		const onaction = show(
			detail(
				{
					state: 'in_review',
					assignee: JONAS,
					proofs: [
						{
							id: 'p1',
							bodyMd: 'Done',
							links: [],
							images: [],
							submittedBy: JONAS,
							createdAt: at(-1),
							onTime: true
						}
					]
				},
				['approve', 'request_changes']
			)
		);
		await page.getByRole('button', { name: 'Ask for changes' }).click();
		const send = page.getByRole('button', { name: 'Ask for changes' });
		await expect.element(send).toBeDisabled();
		await userEvent.fill(page.getByLabelText('Say what needs changing'), 'Add the night buses.');
		await send.click();
		expect(onaction).toHaveBeenCalledWith('request_changes', { note: 'Add the night buses.' });
	});

	it('closes an open step once a refresh takes its action away', async () => {
		const proofs = [
			{
				id: 'p1',
				bodyMd: 'Done',
				links: [],
				images: [],
				submittedBy: JONAS,
				createdAt: at(-1),
				onTime: true
			}
		];
		const before = detail({ state: 'in_review', assignee: JONAS, proofs }, [
			'approve',
			'request_changes'
		]);
		const onaction = vi.fn(async () => true);
		const view = render(ActionBox, {
			situation: situationFor(before, me, NOW),
			task: before,
			steward: false,
			onaction
		});
		await page.getByRole('button', { name: 'Ask for changes' }).click();
		await expect.element(page.getByLabelText('Say what needs changing')).toBeVisible();

		// Someone else approved it meanwhile.
		const after = detail({ state: 'done', assignee: JONAS, proofs }, ['comment']);
		await view.rerender({ situation: situationFor(after, me, NOW), task: after });
		expect(page.getByLabelText('Say what needs changing').query()).toBeNull();
	});

	it('hides giving back behind More, with what it costs', async () => {
		const onaction = show(
			detail({ state: 'taken', assignee: person('me', 'Me'), takenAt: at(-3), dueAt: at(4) }, [
				'submit',
				'give_back'
			])
		);
		expect(page.getByRole('button', { name: "I can't finish it" }).query()).toBeNull();
		await page.getByRole('button', { name: 'More' }).click();
		await expect.element(page.getByText(/costs you nothing before/)).toBeVisible();
		await page.getByRole('button', { name: "I can't finish it" }).click();
		expect(onaction).toHaveBeenCalledWith('give_back');
	});

	it('leaves Approve anyway off the steward line when Looks good is there', async () => {
		show(
			detail({ state: 'in_review', assignee: JONAS }, [
				'approve',
				'request_changes',
				'approve_anyway'
			]),
			{
				steward: true
			}
		);
		await expect.element(page.getByRole('button', { name: 'Looks good' })).toBeVisible();
		expect(page.getByRole('button', { name: 'Approve anyway' }).query()).toBeNull();
	});

	it('gives a steward a line of extra actions, cancel asking why first', async () => {
		const onaction = show(
			detail({ state: 'taken', assignee: LEA, takenAt: at(-1), dueAt: at(6) }, [
				'edit',
				'release',
				'cancel'
			]),
			{ steward: true }
		);
		await expect.element(page.getByText('Steward')).toBeVisible();
		await expect
			.element(page.getByRole('link', { name: 'Edit' }))
			.toHaveAttribute('href', '/tasks/t1/edit');
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		await userEvent.fill(page.getByLabelText(/Why is it no longer needed/), 'The visit moved.');
		await page.getByRole('button', { name: 'Cancel the task' }).click();
		expect(onaction).toHaveBeenCalledWith('cancel', { reason: 'The visit moved.' });
	});
});

describe('boosting from the action box', () => {
	const amount = (n: number) => page.getByRole('button', { name: `${n} ECO`, exact: true });
	const boost = () => page.getByRole('button', { name: 'Boost', exact: true });

	it('sends nothing before the second press, and says what is left first', async () => {
		const onaction = show(detail({}, ['take', 'boost']), { eco: 410 });
		await expect.element(page.getByText(/You have 410\./)).toBeVisible();
		expect(boost().query()).toBeNull();
		await amount(50).click();
		await expect.element(page.getByText('360 ECO left after')).toBeVisible();
		expect(onaction).not.toHaveBeenCalled();
		await boost().click();
		expect(onaction).toHaveBeenCalledWith('boost', { eco: 50, key: expect.any(String) });
		await expect.element(boost()).not.toBeInTheDocument();
	});

	it('puts an amount back when it is pressed again', async () => {
		show(detail({}, ['boost']), { eco: 410 });
		await amount(25).click();
		await expect.element(amount(25)).toHaveAttribute('aria-pressed', 'true');
		await amount(25).click();
		expect(boost().query()).toBeNull();
	});

	it('uses the same key for a retry, another for another amount or the next boost', async () => {
		const onaction = show(detail({}, ['boost']), { eco: 410 });
		const key = (call: number) => onaction.mock.calls[call][1]?.key;
		onaction.mockResolvedValueOnce(false);
		await amount(25).click();
		await boost().click();
		await amount(50).click();
		await boost().click();
		await amount(25).click();
		await boost().click();
		await amount(25).click();
		await boost().click();
		expect(onaction).toHaveBeenCalledTimes(4);
		expect(key(2)).toBe(key(0));
		expect(key(1)).not.toBe(key(0));
		expect(key(3)).not.toBe(key(2));
	});

	it('turns off what the balance does not cover', async () => {
		show(detail({}, ['boost']), { eco: 60 });
		await expect.element(amount(50)).toBeEnabled();
		await expect.element(amount(100)).toBeDisabled();
	});

	it('says so in one line when there is too little for any boost', async () => {
		show(detail({}, ['boost']), { eco: 10 });
		await expect.element(page.getByText(/The smallest boost is 25 ECO\./)).toBeVisible();
		expect(amount(25).query()).toBeNull();
	});

	it.each([
		['level', { whoCanTake: 'experienced' as const }],
		['full', {}],
		['trial_late', { state: 'overdue' as const, assignee: JONAS, dueAt: at(-2) }]
	] as const)('is there when taking is not (%s)', async (blocked, over) => {
		show(detail({ ...over, blocked }, ['boost']), { eco: 100 });
		await expect.element(page.getByText('Boost this task')).toBeVisible();
		expect(page.getByRole('button', { name: "I'll do it" }).query()).toBeNull();
	});

	it('is not there for the person doing the task', async () => {
		show(detail({ state: 'taken', assignee: person('me', 'Me'), dueAt: at(3) }, ['submit']), {
			eco: 100
		});
		await expect.element(page.getByText("You're on it")).toBeVisible();
		expect(page.getByText('Boost this task').query()).toBeNull();
	});

	it('gives way while a step is open, and still knows a boost whose answer was lost', async () => {
		const onaction = show(
			detail({ state: 'overdue', assignee: JONAS, dueAt: at(-2) }, ['cancel', 'boost']),
			{ steward: true, eco: 100 }
		);
		onaction.mockResolvedValueOnce(false);
		await amount(25).click();
		await boost().click();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect.element(page.getByText('Cancel this task?')).toBeVisible();
		await expect.element(page.getByText('Boost this task')).not.toBeVisible();
		await page.getByRole('button', { name: 'Back' }).click();
		await boost().click();
		expect(onaction.mock.calls[1][1]?.key).toBe(onaction.mock.calls[0][1]?.key);
	});

	it('offers thanks on a done task as a plain button', async () => {
		const onaction = show(detail({ state: 'done', assignee: JONAS }, ['thank']));
		const button = page.getByRole('button', { name: 'Say thanks to Jonas' });
		await expect.element(button).toHaveClass(/btn-secondary/);
		await button.click();
		expect(onaction).toHaveBeenCalledWith('thank');
	});
});
