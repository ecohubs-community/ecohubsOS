<script lang="ts">
	import type { Snippet } from 'svelte';

	// A toggle (aria-pressed) or, with `removable`, a tag that removes itself on click.
	let {
		on = false,
		removable = false,
		label,
		onclick,
		children
	}: {
		on?: boolean;
		removable?: boolean;
		label?: string;
		onclick: () => void;
		children: Snippet;
	} = $props();

	const active = $derived(on || removable);
</script>

<button
	type="button"
	aria-pressed={removable ? undefined : on}
	aria-label={label}
	{onclick}
	class="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-[13.5px] transition-colors {active
		? 'border-ecohubs-dark bg-ecohubs-dark text-white'
		: 'border-stone-300 bg-white text-stone-700 hover:border-ecohubs-dark'}"
	>{@render children()}{#if removable}<span aria-hidden="true">×</span>{/if}</button
>
