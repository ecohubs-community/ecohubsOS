<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import StewardsLink from '$lib/components/members/StewardsLink.svelte';
</script>

<svelte:head
	><title
		>{page.status === 404 ? 'Profile not available' : 'Something went wrong'} · ecohubsOS</title
	></svelte:head
>

{#if page.status === 404}
	<!-- One page for standby, exited, unlisted and unknown ids alike. -->
	<div class="card max-w-xl px-7 py-8">
		<p class="kicker mb-3">Members</p>
		<h1 class="font-serif text-[2rem] leading-tight font-medium sm:text-[2.4rem]">
			This profile <span class="story">isn’t available</span>
		</h1>
		<p class="mt-3.5 text-[15.5px] leading-relaxed text-stone-800">
			The member may be on standby or no longer a member, or the link may be out of date. This page
			looks the same in every case, so it doesn’t reveal which.
		</p>
		<p class="mt-3 text-[15.5px] leading-relaxed text-stone-800">
			If you need someone for EcoHubs work, a steward can help you find the right person.
		</p>
		<div class="mt-5 flex flex-wrap gap-2.5">
			<a href={resolve('/members')} class="btn-primary min-h-[46px]">Back to members</a>
			<StewardsLink class="btn-secondary min-h-[46px]" />
		</div>
	</div>
{:else}
	<div class="max-w-xl">
		<p class="kicker mb-3">{page.status}</p>
		<h1 class="font-serif text-[2.4rem] leading-tight font-medium">
			{page.status === 403 ? "This page isn't open to you" : 'Something went wrong'}
		</h1>
		<p class="mt-3 text-base leading-relaxed text-stone-600">{page.error?.message}</p>
		<a href={resolve('/')} class="btn-primary mt-6">Back to Home</a>
	</div>
{/if}
