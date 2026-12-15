<!--
	A textarea with three buttons that write Markdown for you: Bold, List and
	Link. What is stored is plain Markdown; pages show it with MarkdownView.
-->
<script lang="ts">
	import { tick } from 'svelte';

	let {
		value = $bindable(''),
		label,
		id,
		rows = 5,
		maxlength,
		placeholder,
		hint,
		error,
		required = false
	}: {
		value?: string;
		label: string;
		/** Needed so the label points at the textarea. */
		id: string;
		rows?: number;
		maxlength?: number;
		placeholder?: string;
		hint?: string;
		/** Shown under the field, which turns red. */
		error?: string;
		required?: boolean;
	} = $props();

	// The toolbar needs the textarea's selection.
	let textarea: HTMLTextAreaElement | undefined;
	const keep = (el: HTMLTextAreaElement) => {
		textarea = el;
		return () => (textarea = undefined);
	};

	const describedBy = $derived(
		[error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') ||
			undefined
	);

	/** Replace the selection and then select `from`..`to` inside the new text. */
	async function replace(start: number, end: number, text: string, from: number, to: number) {
		value = value.slice(0, start) + text + value.slice(end);
		await tick();
		textarea?.focus();
		textarea?.setSelectionRange(start + from, start + to);
	}

	function bold() {
		if (!textarea) return;
		const { selectionStart: s, selectionEnd: e } = textarea;
		const picked = value.slice(s, e) || 'bold text';
		replace(s, e, `**${picked}**`, 2, 2 + picked.length);
	}

	function list() {
		if (!textarea) return;
		const { selectionStart: s, selectionEnd: e } = textarea;
		// Whole lines from the one the selection starts on.
		const lineStart = value.lastIndexOf('\n', s - 1) + 1;
		const block = value.slice(lineStart, e) || '';
		const lines = block.split('\n');
		const listed = lines.every((l) => l.startsWith('- ') || l === '')
			? lines.map((l) => l.replace(/^- /, ''))
			: lines.map((l) => (l.startsWith('- ') ? l : `- ${l}`));
		const text = listed.join('\n');
		replace(lineStart, e, text, text.length, text.length);
	}

	function link() {
		if (!textarea) return;
		const { selectionStart: s, selectionEnd: e } = textarea;
		const picked = value.slice(s, e) || 'link text';
		const text = `[${picked}](https://)`;
		// Select the address part, ready to paste over.
		replace(s, e, text, picked.length + 3, text.length - 1);
	}
</script>

<div class="flex flex-col gap-1.5">
	<label for={id} class="text-[15px] font-semibold">{label}</label>
	<div
		class="overflow-hidden rounded-xl border bg-white focus-within:border-ecohubs-dark {error
			? 'border-rose-600'
			: 'border-stone-300'}"
	>
		<div
			role="toolbar"
			aria-label="Formatting"
			aria-controls={id}
			class="flex gap-0.5 border-b border-stone-100 px-1.5 py-1"
		>
			<button type="button" class="tool" aria-label="Bold" onclick={bold}>
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"></path></svg
				>
			</button>
			<button type="button" class="tool" aria-label="List" onclick={list}>
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					aria-hidden="true"
					><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"></path></svg
				>
			</button>
			<button type="button" class="tool" aria-label="Link" onclick={link}>
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					aria-hidden="true"
					><path
						d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"
					></path></svg
				>
			</button>
		</div>
		<textarea
			{@attach keep}
			bind:value
			{id}
			{rows}
			{maxlength}
			{placeholder}
			{required}
			aria-invalid={error ? true : undefined}
			aria-describedby={describedBy}
			class="block w-full resize-y border-0 px-3.5 py-3 text-[15px] leading-relaxed focus:ring-0"
		></textarea>
	</div>
	{#if error}
		<p id="{id}-error" class="text-sm text-rose-700">{error}</p>
	{/if}
	{#if hint}
		<p id="{id}-hint" class="text-[13px] text-ecohubs-muted">{hint}</p>
	{/if}
</div>

<style>
	.tool {
		display: inline-flex;
		height: 36px;
		width: 36px;
		align-items: center;
		justify-content: center;
		border-radius: 8px;
		color: var(--color-stone-700);
	}
	.tool:hover {
		background: var(--color-ecohubs-ivory);
		color: var(--color-ecohubs-dark);
	}
</style>
