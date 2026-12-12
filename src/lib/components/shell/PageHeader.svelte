<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		kicker,
		title,
		intro,
		actions
	}: {
		kicker?: string;
		title: string;
		intro?: string;
		/** Buttons to the right of the heading, e.g. "New proposal". */
		actions?: Snippet;
	} = $props();
</script>

<header class="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
	<div class="max-w-2xl">
		{#if kicker}
			<p class="kicker mb-3">{kicker}</p>
		{/if}
		<h1 class="font-serif text-[2.4rem] leading-tight font-medium tracking-tight">{title}</h1>
		{#if intro}
			<p class="mt-2.5 text-base leading-relaxed text-stone-600">{intro}</p>
		{/if}
	</div>
	{#if actions}
		<div class="flex flex-wrap gap-2">{@render actions()}</div>
	{/if}
</header>
