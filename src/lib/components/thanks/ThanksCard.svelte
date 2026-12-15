<!--
	One thank-you, on Home and on a profile. The note is plain text. A steward
	can hide it, after one step that says what hiding does not undo.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import { ago, shortDate, shortName } from '$lib/tasks/words';
	import { toast } from '$lib/toast.svelte';
	import type { ThanksView } from '$lib/thanks';

	let {
		thanks,
		now,
		canHide = false
	}: {
		thanks: ThanksView;
		now: Date;
		canHide?: boolean;
	} = $props();

	let asking = $state(false);
	let busy = $state(false);

	/** "Today", "Yesterday", "Dec 11". */
	const day = $derived.by(() => {
		const text = ago(thanks.createdAt, now);
		if (text === 'today') return 'Today';
		if (text === 'yesterday') return 'Yesterday';
		return shortDate(thanks.createdAt);
	});

	async function hide() {
		busy = true;
		try {
			const res = await fetch(`/api/thanks/${encodeURIComponent(thanks.id)}/hide`, {
				method: 'POST'
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				toast.error(body.message ?? 'That did not work. Try again.');
				return;
			}
			toast.success('Hidden.');
			await invalidateAll();
		} catch {
			toast.error('That did not go through. Check your connection and try again.');
		} finally {
			busy = false;
		}
	}
</script>

<article
	class="flex w-full flex-col gap-2 rounded-2xl border border-stone-200/80 bg-white px-5 py-4"
>
	<p class="text-sm text-stone-700">
		<strong class="font-semibold text-ecohubs-text">{shortName(thanks.from)}</strong> thanked
		<strong class="font-semibold text-ecohubs-text">{shortName(thanks.to)}</strong>
	</p>
	<p class="font-story text-[16.5px] leading-normal break-words text-stone-800 italic">
		“{thanks.note}”
	</p>
	{#if thanks.task}
		<p class="text-[13.5px]">
			<a href={resolve('/(app)/tasks/[id]', { id: thanks.task.id })} class="link"
				>{thanks.task.title}</a
			>
		</p>
	{/if}
	<p class="mt-auto flex items-center justify-between gap-3 pt-1 text-[13px] text-ecohubs-muted">
		<span class="flex items-center gap-1.5">
			{day}
			{#if canHide && !asking}
				<span aria-hidden="true">·</span>
				<button type="button" class="min-h-8 underline" onclick={() => (asking = true)}>Hide</button
				>
			{/if}
		</span>
		{#if thanks.eco > 0}
			<span class="font-mono text-[12.5px] text-ecohubs-dark">+{thanks.eco} ECO</span>
		{/if}
	</p>
	{#if asking}
		<div class="flex flex-col gap-2 border-t border-stone-100 pt-3 text-[13.5px]">
			<p class="leading-normal text-stone-700">
				Hide this from everyone?{thanks.eco > 0 ? ' The ECO stays where it went.' : ''} The post on Discord
				stays. Delete it there too if it needs to go.
			</p>
			<div class="flex items-center gap-2">
				<button type="button" class="btn-danger" disabled={busy} onclick={hide}>Hide it</button>
				<button
					type="button"
					class="min-h-10 px-3 text-sm font-medium text-stone-600"
					disabled={busy}
					onclick={() => (asking = false)}>Back</button
				>
			</div>
		</div>
	{/if}
</article>
