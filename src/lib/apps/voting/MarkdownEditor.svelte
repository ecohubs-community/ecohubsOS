<script lang="ts">
	import MarkdownView from './MarkdownView.svelte';

	interface Props {
		value: string;
		maxLength?: number;
		placeholder?: string;
		rows?: number;
	}

	let {
		value = $bindable(''),
		maxLength = 10000,
		placeholder = 'Write your proposal in Markdown…',
		rows = 14
	}: Props = $props();

	let showPreview = $state(false);
</script>

<div
	class="flex flex-col overflow-hidden rounded-xl border border-stone-300 bg-white focus-within:border-ecohubs-dark"
>
	<div class="flex items-center gap-1 border-b border-stone-200 bg-stone-50 px-2 py-1.5">
		<button
			type="button"
			class="inline-flex h-9 items-center rounded-full px-3.5 text-sm transition-colors {showPreview
				? 'text-stone-600 hover:text-ecohubs-dark'
				: 'bg-white font-medium text-ecohubs-dark ring-1 ring-stone-200'}"
			aria-pressed={!showPreview}
			onclick={() => (showPreview = false)}
		>
			Write
		</button>
		<button
			type="button"
			class="inline-flex h-9 items-center rounded-full px-3.5 text-sm transition-colors {showPreview
				? 'bg-white font-medium text-ecohubs-dark ring-1 ring-stone-200'
				: 'text-stone-600 hover:text-ecohubs-dark'}"
			aria-pressed={showPreview}
			onclick={() => (showPreview = true)}
		>
			Preview
		</button>
		<span
			class="ml-auto pr-1 font-mono text-[11px] {value.length > maxLength
				? 'text-rose-700'
				: 'text-stone-500'}"
		>
			{value.length} / {maxLength}
		</span>
	</div>

	{#if showPreview}
		<div class="max-h-[30rem] min-h-64 overflow-y-auto px-4 py-3.5 text-[15px] leading-relaxed">
			{#if value.trim()}
				<MarkdownView source={value} />
			{:else}
				<p class="text-stone-500 italic">Nothing to preview yet.</p>
			{/if}
		</div>
	{:else}
		<textarea
			class="min-h-64 w-full resize-y border-0 bg-transparent px-4 py-3.5 text-[15px] leading-relaxed text-ecohubs-text placeholder:text-stone-400 focus:ring-0"
			bind:value
			{placeholder}
			{rows}
			maxlength={maxLength}
		></textarea>
	{/if}
</div>
