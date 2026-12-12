<script lang="ts">
	import { type OnboardingCard, cardSummary, nextAction } from './types';

	let {
		card,
		selected = false,
		onclick
	}: { card: OnboardingCard; selected?: boolean; onclick: () => void } = $props();

	const initials = $derived(
		card.fullName
			.split(/\s+/)
			.slice(0, 2)
			.map((p) => p[0]?.toUpperCase() ?? '')
			.join('')
	);

	const next = $derived(nextAction(card));
	const summary = $derived(cardSummary(card));
</script>

<button
	type="button"
	{onclick}
	aria-pressed={selected}
	class="flex w-full flex-col gap-2 rounded-2xl bg-white px-3.5 py-3 text-left text-ecohubs-text transition-colors {selected
		? 'border-2 border-ecohubs-dark'
		: 'border border-stone-200 hover:border-ecohubs-primary/50'}"
>
	<span class="flex items-center gap-2.5">
		<span
			class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-50 text-[11.5px] font-semibold text-ecohubs-dark"
		>
			{#if card.avatarUrl}
				<img src={card.avatarUrl} alt="" class="h-full w-full object-cover" />
			{:else}
				{initials || '?'}
			{/if}
		</span>
		<span class="min-w-0 flex-1 truncate text-[14.5px] font-semibold">{card.fullName}</span>
	</span>

	<span class="text-[13px] leading-snug text-stone-600">{summary}</span>

	{#if next}
		<span
			class="self-start rounded-full px-2.5 py-1 text-[12.5px] font-semibold {next.urgent
				? 'bg-amber-100 text-amber-900'
				: 'bg-emerald-100 text-emerald-900'}"
		>
			{next.label}
		</span>
	{/if}

	{#if card.noteCount > 0}
		<span class="font-mono text-[11px] text-stone-500">
			{card.noteCount === 1 ? '1 note' : `${card.noteCount} notes`}
		</span>
	{/if}
</button>
