<script lang="ts">
	import type { Snippet } from 'svelte';
	import logo from '$lib/assets/ecohubs-logo.svg';

	// The frame for the pages a person sees outside the sidebar layout:
	// /login, /onboarding and /standby. A white bar with the wordmark, then
	// the page on the off-white background. The page brings its own h1.
	let {
		aside,
		children
	}: {
		/** Small text at the right of the bar, e.g. the onboarding step. */
		aside?: Snippet;
		children: Snippet;
	} = $props();
</script>

<div class="flex min-h-dvh flex-col bg-ecohubs-base text-ecohubs-text">
	<header class="border-b border-stone-200 bg-white">
		<div
			class="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5 sm:px-6"
		>
			<div class="flex items-center gap-2.5">
				<img src={logo} alt="" class="h-8 w-8" />
				<span
					class="font-serif text-2xl leading-none font-semibold tracking-tight text-ecohubs-dark"
					>ecohubs<span class="text-ecohubs-primary">OS</span></span
				>
			</div>
			{#if aside}
				<div class="font-mono text-xs text-stone-600">{@render aside()}</div>
			{/if}
		</div>
	</header>

	<main class="flex-1">
		{@render children()}
	</main>
</div>
