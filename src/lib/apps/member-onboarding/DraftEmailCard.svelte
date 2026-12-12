<script lang="ts">
	import Icon from '@iconify/svelte';
	import { type DraftEmail, emailKindMeta, fmtRelative } from './types';

	let { draft, onclick }: { draft: DraftEmail; onclick: () => void } = $props();

	const meta = $derived(emailKindMeta(draft.kind));
</script>

<button
	type="button"
	{onclick}
	class="w-full rounded-2xl border border-stone-200 bg-white p-3 text-left transition-colors hover:border-ecohubs-primary/50"
>
	<span class="flex items-start gap-2.5">
		<span
			class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border {meta.toneClass}"
		>
			<Icon icon={meta.icon} class="h-3.5 w-3.5" />
		</span>
		<span class="min-w-0 flex-1">
			<span class="flex items-baseline justify-between gap-2">
				<span class="text-[12.5px] font-semibold text-stone-700">{meta.label}</span>
				{#if draft.createdAt}
					<span class="shrink-0 font-mono text-[10.5px] text-stone-500">
						{fmtRelative(draft.createdAt)}
					</span>
				{/if}
			</span>
			<span class="block truncate text-sm font-medium text-ecohubs-text">{draft.displayName}</span>
			<span class="block truncate text-xs text-stone-500">{draft.subject}</span>
		</span>
	</span>
</button>
