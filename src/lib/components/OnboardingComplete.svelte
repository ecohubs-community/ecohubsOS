<script lang="ts">
	import Icon from '@iconify/svelte';
	import { fade } from 'svelte/transition';

	// The last card of the onboarding wizard. `onEnter` marks onboarding
	// complete on the server and sends the member to Home.
	let { onEnter }: { onEnter: () => void | Promise<void> } = $props();

	let entering = $state(false);

	async function handleEnter() {
		// Not reset afterwards: on success the page navigates away, and on
		// failure the wizard swaps this card out to show the error.
		entering = true;
		await onEnter();
	}
</script>

<div in:fade={{ duration: 200 }}>
	<p class="kicker text-emerald-700">Done</p>
	<h2 class="mt-2 font-serif text-[1.85rem] leading-tight font-medium">
		You're a member. <span class="story">Welcome in.</span>
	</h2>
	<p class="mt-2.5 max-w-[560px] text-[15.5px] leading-relaxed text-stone-600">
		Home lists whatever is waiting on you, starting with short videos from the Wayfinder that show
		you around. Work you can pick up is under Tasks, where you earn ECO and XP for what you finish.
	</p>
	<div class="mt-7 flex flex-wrap gap-3">
		<button
			type="button"
			onclick={handleEnter}
			disabled={entering}
			class="btn-primary px-6 py-3 text-[15px]"
		>
			{#if entering}
				<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
				Opening Home…
			{:else}
				Go to Home
				<Icon icon="tabler:arrow-right" class="h-4 w-4" />
			{/if}
		</button>
	</div>
</div>
