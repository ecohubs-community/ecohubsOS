<script lang="ts">
	import type { Component } from 'svelte';
	import Icon from '@iconify/svelte';
	import { fade, scale } from 'svelte/transition';

	let {
		component,
		title,
		onClose
	}: {
		component: Component;
		title: string;
		onClose: () => void;
	} = $props();
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') onClose();
	}}
/>

<!-- A dialog over the onboarding wizard, e.g. the Puckstack sign-up. -->
<div
	class="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/30 sm:items-center sm:p-4"
	transition:fade={{ duration: 200 }}
>
	<div
		class="relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white sm:max-h-[85dvh] sm:rounded-3xl"
		role="dialog"
		aria-modal="true"
		aria-labelledby="onboarding-dialog-title"
		transition:scale={{ start: 0.97, duration: 200 }}
	>
		<div
			class="flex shrink-0 items-center justify-between gap-3 border-b border-stone-200 py-2 pr-2 pl-6"
		>
			<h2 id="onboarding-dialog-title" class="font-serif text-lg font-medium">{title}</h2>
			<button
				type="button"
				onclick={onClose}
				aria-label="Close"
				class="flex h-10 w-10 items-center justify-center rounded-full text-stone-600 transition-colors hover:bg-ecohubs-ivory hover:text-ecohubs-text"
			>
				<Icon icon="tabler:x" class="h-5 w-5" />
			</button>
		</div>
		<div class="flex-1 overflow-y-auto">
			{#if component}
				{@const App = component}
				<App onDone={onClose} />
			{/if}
		</div>
	</div>
</div>
