<script lang="ts">
	import Icon from '@iconify/svelte';
	import { portal } from '$lib/actions/portal';

	interface Props {
		choice: string;
		open: boolean;
		onCancel: () => void;
		onConfirm: (reason: string) => Promise<void> | void;
	}

	let { choice, open, onCancel, onConfirm }: Props = $props();

	const REASON_MAX = 1000;

	let reason = $state('');
	let submitting = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		if (open) {
			reason = '';
			error = null;
			submitting = false;
		}
	});

	async function confirm() {
		if (submitting) return;
		submitting = true;
		error = null;
		try {
			await onConfirm(reason.trim());
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to submit vote';
			submitting = false;
		}
	}

	function handleBackdrop(e: MouseEvent) {
		if (e.target === e.currentTarget) onCancel();
	}

	function handleKey(e: KeyboardEvent) {
		if (e.key === 'Escape') onCancel();
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/30 p-4"
		use:portal
		onclick={handleBackdrop}
		onkeydown={handleKey}
		role="dialog"
		aria-modal="true"
		aria-labelledby="vote-modal-title"
		tabindex="-1"
	>
		<div
			class="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white"
		>
			<div class="flex items-center justify-between gap-4 border-b border-stone-200 px-6 py-4">
				<h2 id="vote-modal-title" class="font-serif text-xl font-medium">Confirm your vote</h2>
				<button
					type="button"
					class="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-ecohubs-text"
					onclick={onCancel}
					aria-label="Close"
				>
					<Icon icon="tabler:x" class="h-4 w-4" />
				</button>
			</div>

			<div class="overflow-y-auto px-6 py-5">
				<p class="text-[15px] text-stone-800">
					You are about to vote
					<strong class="font-semibold text-ecohubs-dark">{choice}</strong>.
				</p>
				<p class="mt-1 mb-5 text-sm text-stone-500">Once submitted, your vote cannot be changed.</p>

				<label class="mb-2 block text-sm font-medium text-stone-800" for="vote-reason">
					Reason <span class="font-normal text-stone-500">(optional)</span>
				</label>
				<textarea
					id="vote-reason"
					class="field resize-y"
					bind:value={reason}
					maxlength={REASON_MAX}
					rows="4"
					placeholder="Explain your vote so others understand…"
				></textarea>
				<div class="mt-1.5 text-right font-mono text-[11px] text-stone-500">
					{reason.length} / {REASON_MAX}
				</div>

				{#if error}
					<div
						class="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
					>
						{error}
					</div>
				{/if}
			</div>

			<div class="flex flex-wrap justify-end gap-2 border-t border-stone-200 px-6 py-4">
				<button type="button" class="btn-secondary" onclick={onCancel} disabled={submitting}>
					Cancel
				</button>
				<button type="button" class="btn-primary" onclick={confirm} disabled={submitting}>
					{submitting ? 'Submitting…' : `Vote ${choice}`}
				</button>
			</div>
		</div>
	</div>
{/if}
