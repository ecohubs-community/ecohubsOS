<!--
	The one box on a task page that says where things stand and what the viewer
	can do. It only lays out `situationFor`; which buttons exist comes from
	`availableActions` on the server, so a button here is never refused there
	for a reason the box did not show.

	Boosting sits under the main button and is there even when taking the task
	is not.

	Actions that need a word first (asking for changes, cancelling) or that are
	hard to undo (archiving, releasing) open a small step inside the box.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import BoostSection from './BoostSection.svelte';
	import TaskTag from './TaskTag.svelte';
	import { xpFromEco } from '$lib/policy';
	import { taskPayout } from '$lib/tasks/payout';
	import { shortDate } from '$lib/tasks/words';
	import { LIMITS } from '$lib/tasks/validation';
	import {
		STEWARD_LINE_ACTIONS,
		STEWARD_LINE_LABEL,
		type BoxButton,
		type Situation
	} from '$lib/tasks/situation';
	import type { TaskAction } from '$lib/tasks/actions';
	import type { TaskDetail } from '$lib/tasks/view';

	let {
		situation,
		task,
		busy = false,
		steward = false,
		eco = 0,
		onaction
	}: {
		situation: Situation;
		task: TaskDetail;
		busy?: boolean;
		/** Labels the line of extra actions as a steward's rather than the poster's. */
		steward?: boolean;
		/** The viewer's balance, for boosting. */
		eco?: number;
		/**
		 * Runs an action. `submit` opens the form on the page instead of posting.
		 * Resolves true when it went through, so the box can close its step.
		 */
		onaction: (action: TaskAction, body?: Record<string, string | number>) => Promise<boolean>;
	} = $props();

	interface Step {
		action: TaskAction;
		title: string;
		confirm: string;
		/** A text field to fill in first, posted under this key. */
		field?: { key: 'note' | 'reason'; label: string; required: boolean };
		danger?: boolean;
	}

	const STEPS: Partial<Record<TaskAction, Step>> = {
		request_changes: {
			action: 'request_changes',
			title: 'What needs changing?',
			confirm: 'Ask for changes',
			field: { key: 'note', label: 'Say what needs changing', required: true }
		},
		approve_anyway: {
			action: 'approve_anyway',
			title: 'Approve this as a steward?',
			confirm: 'Approve anyway',
			field: { key: 'note', label: 'A note for the person who did it (optional)', required: false }
		},
		cancel: {
			action: 'cancel',
			title: 'Cancel this task?',
			confirm: 'Cancel the task',
			field: { key: 'reason', label: 'Why is it no longer needed? (optional)', required: false },
			danger: true
		},
		release: {
			action: 'release',
			title: 'Put it back on the list?',
			confirm: 'Release it',
			danger: true
		},
		archive: {
			action: 'archive',
			title: 'Archive this task? It leaves every list.',
			confirm: 'Archive it',
			danger: true
		}
	};

	let step = $state<Step | null>(null);
	// A refresh may have taken the action away (someone else acted first).
	const stepOpen = $derived(step !== null && task.actions.includes(step.action));
	let text = $state('');
	let moreOpen = $state(false);

	const reward = $derived.by(() => {
		if (task.state === 'done') return task.completedAt ? shortDate(task.completedAt) : '';
		if (task.state === 'cancelled' || task.state === 'archived') return '';
		const late = task.wentOverdue || task.state === 'overdue';
		const eco = taskPayout({
			base: task.rewardEco,
			bonusEarned: task.bonusEarned,
			wentOverdue: late
		}).taskEco;
		const shown = late ? eco : task.rewardEco;
		return `+${shown} ECO · ${xpFromEco(shown)} XP`;
	});

	// Steward and creator actions the main buttons don't already offer.
	const stewardLine = $derived(
		STEWARD_LINE_ACTIONS.filter(
			(a) =>
				task.actions.includes(a) &&
				// "Looks good" already does what "Approve anyway" would.
				!(a === 'approve_anyway' && task.actions.includes('approve')) &&
				!(situation.primary?.kind === 'action' && situation.primary.action === a) &&
				!(situation.secondary?.kind === 'action' && situation.secondary.action === a)
		)
	);

	function start(action: TaskAction) {
		const s = STEPS[action];
		if (s) {
			step = s;
			text = '';
			return;
		}
		onaction(action);
	}

	async function confirmStep(e: SubmitEvent) {
		e.preventDefault();
		if (!step) return;
		const body = step.field ? { [step.field.key]: text.trim() } : undefined;
		if (await onaction(step.action, body)) step = null;
	}
</script>

{#snippet button(b: BoxButton, primary: boolean)}
	{@const cls = primary
		? 'btn-primary min-h-12 w-full text-[15px]'
		: 'btn-secondary min-h-12 w-full bg-white text-[15px]'}
	{#if b.kind === 'link'}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an app path from situationFor, e.g. /tasks?tab=mine -->
		<a href={b.href} class={cls}>{b.label}</a>
	{:else}
		<button type="button" class={cls} disabled={busy} onclick={() => start(b.action)}
			>{b.label}</button
		>
	{/if}
{/snippet}

<section
	aria-label="What you can do"
	class="flex flex-col gap-3.5 rounded-[20px] border border-stone-200 bg-white p-[22px]"
>
	<div class="flex items-center justify-between gap-2">
		{#if situation.tag}<TaskTag tag={situation.tag} />{:else}<span></span>{/if}
		{#if reward}<span class="font-mono text-xs text-stone-600">{reward}</span>{/if}
	</div>

	<p class="font-serif text-[22px] leading-tight font-medium">{situation.headline}</p>

	{#if situation.quote}
		<blockquote class="rounded-xl bg-ecohubs-ivory px-3.5 py-3 text-[14.5px] leading-normal">
			“{situation.quote}”
		</blockquote>
	{/if}

	{#if situation.line}
		<p class="text-[14.5px] leading-relaxed text-stone-600">{situation.line}</p>
	{/if}

	{#if situation.paid}
		<dl class="flex flex-col gap-1.5 text-sm">
			{#each situation.paid.rows as row (row.label)}
				<div class="flex justify-between">
					<dt class="text-stone-600">{row.label}</dt>
					<dd class="font-mono text-[13px]">{row.value}</dd>
				</div>
			{/each}
			<div class="flex justify-between border-t border-stone-100 pt-1.5 font-semibold">
				<dt>{situation.paid.to}</dt>
				<dd class="font-mono text-[13px]">{situation.paid.total}</dd>
			</div>
		</dl>
	{/if}

	{#if step && stepOpen}
		<form class="flex flex-col gap-3 border-t border-stone-100 pt-3.5" onsubmit={confirmStep}>
			<p class="text-[15px] font-semibold">{step.title}</p>
			{#if step.field}
				<label class="flex flex-col gap-1.5 text-sm">
					<span class="text-stone-700">{step.field.label}</span>
					<textarea
						class="field min-h-24"
						rows="3"
						maxlength={step.field.key === 'note' ? LIMITS.reviewNote.max : 500}
						required={step.field.required}
						bind:value={text}
					></textarea>
				</label>
			{/if}
			<button
				type="submit"
				class="{step.danger ? 'btn-danger' : 'btn-primary'} min-h-12 w-full"
				disabled={busy || (step.field?.required === true && text.trim().length === 0)}
				>{step.confirm}</button
			>
			<button
				type="button"
				class="min-h-9 text-sm font-medium text-stone-600"
				onclick={() => (step = null)}>Back</button
			>
		</form>
	{:else}
		{#if situation.primary}{@render button(situation.primary, true)}{/if}
		<!-- A lone button is the main one, except on a done task, where thanks is an extra. -->
		{#if situation.secondary}{@render button(
				situation.secondary,
				!situation.primary && situation.kind !== 'done'
			)}{/if}
		{#if situation.under}
			<p class="-mt-1 text-center text-[13px] leading-normal text-ecohubs-muted">
				{situation.under}
			</p>
		{/if}

		{#if situation.more}
			<div class="border-t border-stone-100 pt-2.5">
				<button
					type="button"
					class="min-h-9 text-sm font-medium text-stone-600"
					aria-expanded={moreOpen}
					onclick={() => (moreOpen = !moreOpen)}>{moreOpen ? 'Less' : 'More'}</button
				>
				{#if moreOpen}
					<div class="flex flex-col gap-1 pt-1">
						<button
							type="button"
							class="min-h-9 self-start text-[14.5px] font-medium text-ecohubs-dark underline"
							disabled={busy}
							onclick={() => situation.more && start(situation.more.action)}
							>{situation.more.label}</button
						>
						<p class="text-[13px] leading-normal text-ecohubs-muted">{situation.more.line}</p>
					</div>
				{/if}
			</div>
		{/if}
	{/if}

	<!-- Hidden rather than gone while a step is open: it remembers a boost whose
	     answer was lost, so pressing again cannot take the ECO twice. -->
	{#if task.actions.includes('boost')}
		<div hidden={stepOpen}>
			<BoostSection {eco} {busy} onboost={(body) => onaction('boost', body)} />
		</div>
	{/if}

	{#if stewardLine.length > 0 && !step}
		<p
			class="flex flex-wrap items-center gap-x-1.5 border-t border-dashed border-stone-200 pt-2.5 text-[13px] text-stone-600"
		>
			<span class="font-mono text-[10px] tracking-[0.12em] text-amber-800 uppercase"
				>{steward ? 'Steward' : 'You posted it'}</span
			>
			{#each stewardLine as a (a)}
				<span aria-hidden="true">·</span>
				{#if a === 'edit'}
					<a
						href={resolve('/(app)/tasks/[id]/edit', { id: task.id })}
						class="text-stone-700 underline">{STEWARD_LINE_LABEL[a]}</a
					>
				{:else}
					<button
						type="button"
						class="min-h-8 text-stone-700 underline"
						disabled={busy}
						onclick={() => start(a)}>{STEWARD_LINE_LABEL[a]}</button
					>
				{/if}
			{/each}
		</p>
	{/if}
</section>
