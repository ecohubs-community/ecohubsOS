<script lang="ts">
	import type { Snippet } from 'svelte';
	import Chip from './Chip.svelte';

	let {
		tags = $bindable(),
		addLabel,
		maxLength,
		max = Number.POSITIVE_INFINITY,
		inputBelow = false,
		hint,
		before
	}: {
		tags: string[];
		/** Placeholder and accessible name of the text box. */
		addLabel: string;
		maxLength: number;
		max?: number;
		/** Put the text box on its own row under the chips. */
		inputBelow?: boolean;
		hint?: string;
		/** Chips to show ahead of the member's own tags. */
		before?: Snippet;
	} = $props();

	let draft = $state('');
	const full = $derived(tags.length >= max);

	function add() {
		const v = draft.trim().slice(0, maxLength).trim();
		draft = '';
		if (!v || full || tags.some((t) => t.toLowerCase() === v.toLowerCase())) return;
		tags = [...tags, v];
	}

	function onkeydown(e: KeyboardEvent) {
		// Enter that confirms an input-method candidate isn't a new tag.
		if (e.key === 'Enter' && !e.isComposing) {
			e.preventDefault();
			add();
		}
	}
</script>

{#snippet adder()}
	<input
		aria-label={addLabel}
		placeholder={addLabel}
		maxlength={maxLength}
		disabled={full}
		bind:value={draft}
		{onkeydown}
		class="w-44 rounded-full border border-stone-300 px-3.5 py-2 text-sm disabled:bg-stone-50"
	/>
	<button
		type="button"
		onclick={add}
		disabled={full}
		class="min-h-9 cursor-pointer rounded-full border border-stone-300 bg-white px-4 text-[13.5px] font-medium text-stone-800 hover:border-ecohubs-dark disabled:opacity-50"
		>Add</button
	>
{/snippet}

<div class="flex flex-wrap items-center gap-1.5">
	{@render before?.()}
	{#each tags as tag (tag)}
		<Chip removable label="Remove {tag}" onclick={() => (tags = tags.filter((t) => t !== tag))}
			>{tag}</Chip
		>
	{/each}
	{#if !inputBelow}
		{@render adder()}
	{/if}
</div>
{#if inputBelow}
	<div class="mt-3 flex flex-wrap items-center gap-2">
		{@render adder()}
		{#if hint}<span class="text-[13px] text-stone-600">{hint}</span>{/if}
	</div>
{:else if hint}
	<p class="mt-2 text-[13px] text-stone-600">{hint}</p>
{/if}
