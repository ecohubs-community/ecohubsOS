<script lang="ts">
	import Icon from '@iconify/svelte';

	// Four channel tiles, shown under the Discord step. Alternate tiles cut
	// a different corner so the row reads as a back-and-forth conversation.
	const channels = [
		{
			icon: 'tabler:speakerphone',
			title: 'Announcements',
			subtitle: "News and what's happening",
			iconColor: 'text-ecohubs-primary'
		},
		{
			icon: 'tabler:messages',
			title: 'Discussions',
			subtitle: 'Day-to-day conversation',
			iconColor: 'text-teal-700'
		},
		{
			icon: 'tabler:calendar-event',
			title: 'Meetings',
			subtitle: 'Community calls & gatherings',
			iconColor: 'text-ecohubs-accent'
		},
		{
			icon: 'tabler:link',
			title: 'Resources',
			subtitle: 'Articles, tools, links',
			iconColor: 'text-ecohubs-dark'
		}
	];
</script>

<div class="rounded-2xl bg-ecohubs-ivory p-4 sm:p-5">
	<h3 class="kicker">What you'll find on Discord</h3>

	<!-- 2×2 on phones, one row on wide screens. -->
	<ul class="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
		{#each channels as ch, i (ch.title)}
			<li
				class="flex flex-col gap-1.5 rounded-2xl border border-stone-200/80 bg-white p-3
					{i % 2 === 0 ? 'rounded-tl-sm' : 'rounded-tr-sm'}"
			>
				<Icon icon={ch.icon} class="h-5 w-5 {ch.iconColor}" />
				<span class="text-sm font-semibold text-ecohubs-text">{ch.title}</span>
				<span class="text-xs leading-snug text-stone-600">{ch.subtitle}</span>
			</li>
		{/each}
	</ul>

	<p class="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
		<span class="tag bg-white text-stone-700">Drop in</span>
		<Icon icon="tabler:arrow-narrow-right" class="h-3 w-3 text-stone-400" />
		<span class="tag bg-emerald-100 text-ecohubs-dark">Text or voice</span>
		<Icon icon="tabler:arrow-narrow-right" class="h-3 w-3 text-stone-400" />
		<span class="tag bg-amber-100 text-amber-900">Meet other members</span>
	</p>
</div>
