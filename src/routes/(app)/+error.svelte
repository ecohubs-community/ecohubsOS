<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head
	><title>{page.status === 403 ? 'Not for you yet' : 'Something went wrong'} · ecohubsOS</title
	></svelte:head
>

<div class="max-w-xl">
	<p class="kicker mb-3">{page.status}</p>
	{#if page.status === 403}
		<h1 class="font-serif text-[2.4rem] leading-tight font-medium">This page isn't open to you</h1>
	{:else if page.status === 404}
		<h1 class="font-serif text-[2.4rem] leading-tight font-medium">There's no page here</h1>
	{:else}
		<h1 class="font-serif text-[2.4rem] leading-tight font-medium">Something went wrong</h1>
	{/if}
	<p class="mt-3 text-base leading-relaxed text-stone-600">{page.error?.message}</p>
	<a href="/" class="btn-primary mt-6">Back to Home</a>
</div>
