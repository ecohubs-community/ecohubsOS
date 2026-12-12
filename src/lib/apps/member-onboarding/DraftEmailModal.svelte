<script lang="ts">
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { portal } from '$lib/actions/portal';
	import { type DraftEmail, emailKindMeta } from './types';

	let { draft, onClose, onDone }: { draft: DraftEmail; onClose: () => void; onDone: () => void } =
		$props();

	// Seeded on mount rather than inline, matching EmailComposerModal. The parent
	// keys this component on the draft id, so selecting a different draft
	// remounts it — no $effect needed to resync, and a steward's half-finished
	// edit is never silently replaced underneath them.
	let subject = $state('');
	let body = $state('');
	let dismissReason = $state('');
	let confirmingDismiss = $state(false);
	let busy = $state<null | 'send' | 'dismiss'>(null);
	let error = $state<string | null>(null);

	const meta = $derived(emailKindMeta(draft.kind));
	const edited = $derived(subject !== draft.subject || body !== draft.body);

	onMount(() => {
		subject = draft.subject;
		body = draft.body;
	});

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onClose();
	}

	async function act(action: 'send' | 'dismiss') {
		error = null;
		busy = action;
		try {
			const res = await fetch(`/api/member-emails/${draft.id}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(
					action === 'send'
						? { action, subject, body }
						: { action, reason: dismissReason || undefined }
				)
			});
			if (!res.ok) {
				const payload = await res.json().catch(() => ({}));
				throw new Error(payload.message ?? `Could not ${action} this email`);
			}
			onDone();
			onClose();
		} catch (err) {
			error = err instanceof Error ? err.message : `Could not ${action} this email`;
		} finally {
			busy = null;
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	use:portal
	class="fixed inset-0 z-[9999] flex items-end justify-center bg-stone-900/30 p-0 sm:items-center sm:p-4"
	role="presentation"
	onclick={(e) => e.target === e.currentTarget && onClose()}
>
	<div
		class="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white text-ecohubs-text sm:max-h-[90vh] sm:rounded-3xl"
		role="dialog"
		aria-modal="true"
		aria-label="Review member email"
	>
		<!-- Header -->
		<div class="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4 sm:px-6">
			<div class="min-w-0">
				<span
					class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium {meta.toneClass}"
				>
					<Icon icon={meta.icon} class="h-3 w-3" />
					{meta.label}
				</span>
				<h2 class="mt-1.5 truncate font-serif text-xl font-medium">To {draft.displayName}</h2>
				<p class="truncate text-[13px] text-stone-600">{draft.email}</p>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-700 hover:border-ecohubs-dark"
				aria-label="Close"
			>
				<Icon icon="tabler:x" class="h-4.5 w-4.5" />
			</button>
		</div>

		<div class="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
			{#if meta.hint}
				<p class="rounded-xl bg-ecohubs-ivory px-3.5 py-2.5 text-[13.5px] text-stone-700">
					{meta.hint}
				</p>
			{/if}

			<label class="block">
				<span class="mb-1 block text-[13px] font-medium text-stone-700">Subject</span>
				<input bind:value={subject} class="field" />
			</label>

			<label class="block">
				<span class="mb-1 block text-[13px] font-medium text-stone-700">
					Message
					<span class="font-normal text-stone-500">(edit freely, this is what they receive)</span>
				</span>
				<textarea
					bind:value={body}
					rows="14"
					class="field resize-y font-mono text-[13px] leading-relaxed"
				></textarea>
			</label>

			{#if error}
				<p
					class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
					role="alert"
				>
					{error}
				</p>
			{/if}

			{#if confirmingDismiss}
				<div class="rounded-2xl border border-stone-200 p-3.5">
					<label for="dismiss-reason" class="mb-2 block text-[13px] text-stone-700">
						Not sending this one? A short note on why helps whoever looks later.
					</label>
					<input
						id="dismiss-reason"
						bind:value={dismissReason}
						placeholder="For example: spoke to them in person"
						class="field"
					/>
				</div>
			{/if}
		</div>

		<!-- Actions -->
		<div
			class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 px-5 py-4 sm:px-6"
		>
			<button
				type="button"
				onclick={() => (confirmingDismiss ? act('dismiss') : (confirmingDismiss = true))}
				disabled={!!busy}
				class="btn-secondary"
			>
				{#if busy === 'dismiss'}
					<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
				{:else}
					{confirmingDismiss ? 'Confirm: don’t send' : 'Don’t send'}
				{/if}
			</button>

			<div class="flex min-w-0 items-center gap-2">
				{#if edited}
					<span class="font-mono text-[11px] text-stone-500 uppercase">Edited</span>
				{/if}
				<button
					type="button"
					onclick={() => act('send')}
					disabled={!!busy || !subject.trim() || !body.trim()}
					class="btn-primary min-w-0"
				>
					{#if busy === 'send'}
						<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
					{:else}
						<Icon icon="tabler:send" class="h-4 w-4" />
					{/if}
					<span class="truncate">Send to {draft.displayName}</span>
				</button>
			</div>
		</div>
	</div>
</div>
