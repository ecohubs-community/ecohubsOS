<!-- This month: who earned the most XP since the 1st, and where the viewer stands. -->
<script lang="ts">
	import Avatar from '$lib/components/members/Avatar.svelte';
	import { initials } from '$lib/members';
	import { shortName } from '$lib/tasks/words';
	import type { LeaderRow } from '$lib/tasks/view';

	let {
		top,
		self,
		month,
		viewerId,
		nextMonth
	}: {
		top: LeaderRow[];
		self: LeaderRow | null;
		month: string;
		viewerId: string;
		/** "January 1". */
		nextMonth: string;
	} = $props();

	const inTop = $derived(top.some((r) => r.userId === viewerId));
</script>

<section class="card p-6" aria-labelledby="month-board">
	<p class="kicker" id="month-board">This month</p>
	<p class="mt-2 mb-4 text-sm text-stone-600">Most XP earned in {month}</p>
	{#if top.length === 0}
		<p class="text-[14.5px] text-stone-600">Nobody has earned XP yet this month.</p>
	{:else}
		<ol class="flex flex-col gap-3">
			{#each top as row (row.userId)}
				<li
					class="flex items-center gap-2.5 {row.userId === viewerId
						? '-mx-3 rounded-xl bg-ecohubs-ivory px-3 py-1.5'
						: ''}"
				>
					<span class="w-4 font-mono text-xs text-ecohubs-muted">{row.rank}</span>
					<Avatar initials={initials(row.name)} src={row.avatar} size="xs" />
					<span
						class="flex-1 text-[14.5px] font-medium {row.userId === viewerId
							? 'text-ecohubs-dark'
							: ''}">{row.userId === viewerId ? 'You' : shortName(row.name)}</span
					>
					<span class="font-mono text-[12.5px] text-stone-700">{row.xp} XP</span>
				</li>
			{/each}
		</ol>
	{/if}
	{#if !inTop}
		<div class="mt-3.5 flex items-center gap-2.5 rounded-xl bg-ecohubs-ivory px-3 py-2.5">
			<span class="w-4 font-mono text-xs text-stone-600">{self?.rank ?? '–'}</span>
			<span class="flex-1 text-[14.5px] font-semibold text-ecohubs-dark">You</span>
			<span class="font-mono text-[12.5px] text-ecohubs-dark">{self?.xp ?? 0} XP</span>
		</div>
	{/if}
	<p class="mt-3.5 text-[13px] leading-normal text-ecohubs-muted">
		Starts again on {nextMonth}. XP from tasks, finishing bonuses, rewards and videos counts.
	</p>
</section>
