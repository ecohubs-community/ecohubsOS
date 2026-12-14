<script lang="ts">
	import { resolve } from '$app/paths';

	let { first, accepted }: { first: string; accepted: boolean } = $props();
</script>

<p
	role="status"
	class="rounded-2xl px-5 py-4 text-[14.5px] leading-normal {accepted
		? 'bg-emerald-50 text-ecohubs-dark'
		: 'bg-stone-100 text-stone-700'}"
>
	{#if accepted}
		Accepted. {first} can now see your contact details.
		<a href="{resolve('/(app)/profile')}?tab=contact" class="link">Sharing with</a> lists everyone who
		can see them.
	{:else}
		Declined. {first}’s request is closed.
	{/if}
</p>
