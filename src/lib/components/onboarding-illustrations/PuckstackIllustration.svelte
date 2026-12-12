<script lang="ts">
	import Icon from '@iconify/svelte';

	// Four "what you'll get" tiles, shown under the Puckstack step. Each
	// has an icon, a short headline and a sub-line; the icon color varies
	// so the row doesn't read as four identical cards.
	const features = [
		{
			icon: 'tabler:stars',
			title: 'Earn XP',
			subtitle: 'Every contribution levels you up',
			iconColor: 'text-ecohubs-primary'
		},
		{
			icon: 'tabler:coin-filled',
			title: 'ECO tokens',
			subtitle: 'Credit for the work you do',
			iconColor: 'text-teal-700'
		},
		{
			icon: 'tabler:checklist',
			title: 'Take on tasks',
			subtitle: 'Community quests waiting',
			iconColor: 'text-ecohubs-accent'
		},
		{
			icon: 'tabler:trophy',
			title: 'See the team',
			subtitle: 'Leaderboard of contributions',
			iconColor: 'text-ecohubs-dark'
		}
	];
</script>

<div class="rounded-2xl bg-ecohubs-ivory p-4 sm:p-5">
	<h3 class="kicker">What you get with Puckstack</h3>

	<!-- 2×2 on phones, one row on wide screens. -->
	<ul class="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
		{#each features as feat (feat.title)}
			<li class="flex flex-col gap-1.5 rounded-xl border border-stone-200/80 bg-white p-3">
				<Icon icon={feat.icon} class="h-5 w-5 {feat.iconColor}" />
				<span class="text-sm font-semibold text-ecohubs-text">{feat.title}</span>
				<span class="text-xs leading-snug text-stone-600">{feat.subtitle}</span>
			</li>
		{/each}
	</ul>

	<p class="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
		<span class="tag bg-white text-stone-700">XP</span>
		<Icon icon="tabler:arrow-narrow-right" class="h-3 w-3 text-stone-400" />
		<span class="tag bg-emerald-100 text-ecohubs-dark">Levels</span>
		<Icon icon="tabler:arrow-narrow-right" class="h-3 w-3 text-stone-400" />
		<span class="tag bg-amber-100 text-amber-900">More permissions</span>
	</p>
</div>
