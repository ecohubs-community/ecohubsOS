<!--
	Thanking a member: a note, some ECO if you like, and what everyone will see,
	said before it is sent.

	A native dialog, which brings the focus trap, Escape and an inert page. On a
	phone it is a sheet from the bottom. Pressing beside it does nothing, so a
	half-written note is not lost by a slip. Mount it to open it; `onclose` runs
	once it has closed, so the parent can unmount it.
-->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Select from '$lib/components/Select.svelte';
	import { firstName } from '$lib/members';
	import { POLICY } from '$lib/policy';
	import { toast } from '$lib/toast.svelte';
	import type { GivingLimits, ThankablePerson } from '$lib/thanks';

	let {
		to = null,
		people = [],
		task = null,
		giving,
		onclose
	}: {
		/** Who to thank. Without it the form asks, from `people`. */
		to?: { id: string; name: string } | null;
		people?: ThankablePerson[];
		/** The done task it is for. */
		task?: { id: string; title: string } | null;
		giving: GivingLimits;
		onclose: () => void;
	} = $props();

	const uid = $props.id();
	const { amounts, noteMax, maxEcoPerDay } = POLICY.thanks;
	// One key while the form is open: sending again after a lost answer must
	// not pay or post twice.
	const key = crypto.randomUUID();

	let dialog: HTMLDialogElement;
	let picked = $state<string | null>(null);
	let note = $state('');
	let choice = $state(0);
	let busy = $state(false);
	let problem = $state('');

	const options = $derived(
		people.map((p) => ({ value: p.id, label: p.name, description: p.description }))
	);
	const person = $derived(to ?? people.find((p) => p.id === picked) ?? null);
	const first = $derived(person ? firstName(person.name) : null);
	const most = $derived(Math.min(giving.eco, giving.leftToday));
	const eco = $derived(choice <= most ? choice : 0);
	const ready = $derived(person !== null && note.trim().length > 0);

	const money = $derived.by(() => {
		const limit =
			giving.leftToday >= maxEcoPerDay
				? `You can send up to ${maxEcoPerDay} ECO a day.`
				: giving.leftToday > 0
					? `You can send ${giving.leftToday} ECO more today.`
					: `You have sent your ${maxEcoPerDay} ECO for today.`;
		if (eco > 0)
			return `From your ${giving.eco} ECO, so you would have ${giving.eco - eco} left. ${limit}`;
		const line = `A note on its own is a fine thank-you. You have ${giving.eco} ECO.`;
		return giving.leftToday < maxEcoPerDay ? `${line} ${limit}` : line;
	});

	function open(node: HTMLDialogElement) {
		dialog = node;
		node.showModal();
		// Start at the first question rather than at the close button.
		node.querySelector<HTMLElement>('[role="combobox"], textarea')?.focus();
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (!ready || !person || busy) return;
		busy = true;
		problem = '';
		try {
			const res = await fetch('/api/thanks', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ toUserId: person.id, note, eco, taskId: task?.id ?? null, key })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				problem = body.message ?? 'That did not work. Try again.';
				// The balance or the day's limit may have moved since the page loaded.
				if (res.status === 409) await invalidateAll();
				return;
			}
			toast.success(`${first} and everyone else can see your thanks now.`);
			dialog.close();
		} catch {
			problem = "We couldn't reach EcoHubs. Send it again: it only goes through once.";
			return;
		} finally {
			busy = false;
		}
		// After closing: a refresh that fails is not a thank-you that failed.
		await invalidateAll();
	}
</script>

<dialog
	{@attach open}
	{onclose}
	oncancel={(e) => {
		if (busy) e.preventDefault();
	}}
	aria-labelledby="{uid}-title"
	class="m-auto max-h-[92dvh] w-full max-w-[520px] overflow-y-auto overscroll-contain rounded-3xl bg-white p-0 text-ecohubs-text shadow-2xl backdrop:bg-stone-900/45 max-sm:mx-0 max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none"
>
	<form class="flex flex-col gap-5 px-5 pt-5 pb-6 sm:p-7" onsubmit={send}>
		<header class="flex items-start justify-between gap-4">
			<div class="min-w-0">
				<h2 id="{uid}-title" class="font-serif text-[24px] leading-tight font-medium">
					{to ? `Say thanks to ${first}` : 'Thank someone'}
				</h2>
				{#if task}
					<p class="mt-1 text-[14.5px] text-stone-600">For “{task.title}”</p>
				{/if}
			</div>
			<button
				type="button"
				aria-label="Close"
				disabled={busy}
				onclick={() => dialog.close()}
				class="-mt-1 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100"
			>
				<svg
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg
				>
			</button>
		</header>

		{#if !to}
			<Select
				label="Who do you want to thank?"
				placeholder="Pick a member"
				{options}
				bind:value={picked}
				disabled={busy}
			/>
		{/if}

		<div>
			<label for="{uid}-note" class="mb-1.5 block text-sm font-semibold"
				>What are you thanking {first ?? 'them'} for?</label
			>
			<textarea
				id="{uid}-note"
				class="field"
				rows="3"
				maxlength={noteMax}
				required
				disabled={busy}
				aria-describedby="{uid}-note-hint"
				bind:value={note}
			></textarea>
			<p
				id="{uid}-note-hint"
				class="mt-1.5 flex justify-between gap-3 text-[13px] text-ecohubs-muted"
			>
				<span>Plain text, up to {noteMax} characters</span>
				<span class="font-mono text-xs whitespace-nowrap">{note.length} / {noteMax}</span>
			</p>
		</div>

		<fieldset disabled={busy} aria-describedby="{uid}-money">
			<legend class="mb-2 text-sm font-semibold"
				>Add some ECO? <span class="font-normal text-ecohubs-muted">(optional)</span></legend
			>
			<div class="flex flex-wrap gap-2">
				{#each amounts as amount (amount)}
					<button
						type="button"
						aria-pressed={eco === amount}
						aria-label={amount === 0 ? 'None' : `${amount} ECO`}
						disabled={amount > most}
						onclick={() => (choice = amount)}
						class="h-11 min-w-16 rounded-full border px-4 text-sm disabled:cursor-not-allowed disabled:opacity-45 {eco ===
						amount
							? 'border-ecohubs-dark bg-ecohubs-dark text-white'
							: 'border-stone-300 bg-white text-stone-800 enabled:hover:border-ecohubs-dark'}"
						>{amount === 0 ? 'None' : amount}</button
					>
				{/each}
			</div>
			<p id="{uid}-money" class="mt-2 text-[13px] leading-normal text-ecohubs-muted">{money}</p>
		</fieldset>

		<div class="flex gap-3 rounded-2xl bg-ecohubs-ivory px-4 py-3.5">
			<svg
				class="mt-0.5 h-[18px] w-[18px] shrink-0 text-ecohubs-dark"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
				><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"></path><circle
					cx="12"
					cy="12"
					r="3"
				></circle></svg
			>
			<p class="text-[13.5px] leading-relaxed text-stone-700">
				<strong class="font-semibold">Everyone in EcoHubs will see this:</strong>
				your name, {first ? `${first}’s name` : 'their name'}, the note and {eco > 0
					? `the ${eco} ECO`
					: 'that no ECO was added'}. It shows on Home for two weeks, stays on {first
					? `${first}’s`
					: 'their'} profile, and is posted on Discord.
			</p>
		</div>

		{#if problem}<p role="alert" class="text-sm text-rose-800">{problem}</p>{/if}

		<div class="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
			<button type="submit" class="btn-primary min-h-12 text-[15px]" disabled={!ready || busy}
				>{eco > 0 ? `Send thanks and ${eco} ECO` : 'Send thanks'}</button
			>
			<button
				type="button"
				class="min-h-11 px-4 text-sm font-medium text-stone-600"
				disabled={busy}
				onclick={() => dialog.close()}>Cancel</button
			>
		</div>
	</form>
</dialog>
