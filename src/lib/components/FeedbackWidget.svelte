<script lang="ts">
	import Icon from '@iconify/svelte';
	import { untrack } from 'svelte';
	import { portal } from '$lib/actions/portal';
	import { os } from '$lib/os.svelte';

	const TITLE_MAX = 100;
	const MESSAGE_MAX = 2000;

	interface FeedbackItem {
		id: string;
		title: string;
		message: string;
		createdAt: string;
	}

	type View = 'form' | 'thanks' | 'list';

	let view = $state<View>('form');
	let title = $state('');
	let message = $state('');
	let submitting = $state(false);
	let error = $state<string | null>(null);

	let items = $state<FeedbackItem[]>([]);
	let loadingList = $state(false);
	let hasLoaded = $state(false);

	const hasItems = $derived(items.length > 0);

	// Load the member's own feedback the first time the form opens.
	$effect(() => {
		if (os.feedbackOpen && !hasLoaded) {
			loadList();
		}
	});

	/**
	 * A prefill arrives when the widget is opened from somewhere that already
	 * knows what the message is about — an access request from a locked app, say.
	 * Only empty fields are filled: anything the member has already written is
	 * theirs to keep, so a prefill never overwrites it. The form is shown
	 * regardless of which view was last up, since a prefill is only ever sent
	 * when there is something to send.
	 *
	 * Tracked by reference rather than by a flag so that a second, different
	 * prefill still lands, while re-runs from unrelated state changes do not
	 * re-apply the same one. `os.closeFeedback()` clears the prefill itself.
	 */
	let appliedPrefill: { subject: string; message: string } | null = null;
	$effect(() => {
		const prefill = os.feedbackPrefill;
		if (!prefill || prefill === appliedPrefill) return;
		appliedPrefill = prefill;
		untrack(() => {
			if (title.trim().length === 0) title = prefill.subject.slice(0, TITLE_MAX);
			if (message.trim().length === 0) message = prefill.message.slice(0, MESSAGE_MAX);
		});
		view = 'form';
	});

	async function loadList() {
		loadingList = true;
		try {
			const res = await fetch('/api/feedback');
			if (res.ok) {
				const data = await res.json();
				items = Array.isArray(data.feedback) ? data.feedback : [];
			}
		} catch {
			// Non-fatal — list simply stays empty
		} finally {
			loadingList = false;
			hasLoaded = true;
		}
	}

	async function submit() {
		if (submitting) return;
		error = null;
		if (title.trim().length === 0) {
			error = 'Please add a short title';
			return;
		}
		if (message.trim().length === 0) {
			error = 'Please write your feedback';
			return;
		}
		submitting = true;
		try {
			const res = await fetch('/api/feedback', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ title: title.trim(), message: message.trim() })
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || `Failed (${res.status})`);
			}
			const data = await res.json();
			if (data.feedback) items = [data.feedback, ...items];
			title = '';
			message = '';
			view = 'thanks';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to send feedback';
		} finally {
			submitting = false;
		}
	}

	function close() {
		os.closeFeedback();
	}

	function formatDate(iso: string) {
		return new Date(iso).toLocaleDateString([], {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}

	function handleKey(e: KeyboardEvent) {
		if (e.key === 'Escape') close();
	}

	function handleBackdrop(e: MouseEvent) {
		if (e.target === e.currentTarget) close();
	}

	/** Move focus into the dialog when it opens, so Escape works straight away. */
	function focusOnOpen(node: HTMLElement) {
		node.focus({ preventScroll: true });
	}

	const HEADINGS: Record<View, string> = {
		form: 'Send feedback',
		thanks: 'Feedback sent',
		list: 'Your feedback'
	};
</script>

<!--
	The form opens from "Send feedback" in the account menu, or from anywhere
	that calls `os.openFeedback()` with a prefill. There is no trigger of its own.
-->
{#if os.feedbackOpen}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/30 sm:items-center sm:p-4"
		use:portal
		onclick={handleBackdrop}
		onkeydown={handleKey}
		role="dialog"
		aria-modal="true"
		aria-labelledby="feedback-heading"
		tabindex="-1"
		use:focusOnOpen
	>
		<div
			class="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white sm:max-w-md sm:rounded-3xl"
		>
			<div
				class="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-3.5 sm:px-6"
			>
				<h2 id="feedback-heading" class="font-serif text-xl font-medium">{HEADINGS[view]}</h2>
				<div class="flex items-center gap-1">
					{#if hasItems}
						{#if view === 'list'}
							<button
								type="button"
								class="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm text-stone-700 transition-colors hover:bg-stone-100 hover:text-ecohubs-dark"
								onclick={() => (view = 'form')}
							>
								<Icon icon="tabler:plus" class="h-4 w-4" /> New
							</button>
						{:else}
							<button
								type="button"
								class="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm text-stone-700 transition-colors hover:bg-stone-100 hover:text-ecohubs-dark"
								onclick={() => (view = 'list')}
							>
								<Icon icon="tabler:list" class="h-4 w-4" /> My feedback
							</button>
						{/if}
					{/if}
					<button
						type="button"
						class="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-ecohubs-text"
						onclick={close}
						aria-label="Close"
					>
						<Icon icon="tabler:x" class="h-4 w-4" />
					</button>
				</div>
			</div>

			<div class="overflow-y-auto px-5 py-5 sm:px-6">
				{#if view === 'form'}
					<p class="mb-5 text-sm leading-relaxed text-stone-600">
						Tell us what would make ecohubsOS better, or about anything that isn't working.
					</p>

					<label class="mb-2 block text-sm font-medium text-stone-800" for="feedback-title"
						>Title</label
					>
					<input
						id="feedback-title"
						class="field mb-4"
						bind:value={title}
						maxlength={TITLE_MAX}
						placeholder="A short summary"
					/>

					<label class="mb-2 block text-sm font-medium text-stone-800" for="feedback-message"
						>Feedback</label
					>
					<textarea
						id="feedback-message"
						class="field resize-y"
						bind:value={message}
						maxlength={MESSAGE_MAX}
						rows="5"
						placeholder="What's on your mind?"
					></textarea>
					<div class="mt-1.5 mb-4 text-right font-mono text-[11px] text-stone-500">
						{message.length} / {MESSAGE_MAX}
					</div>

					{#if error}
						<div
							class="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
						>
							{error}
						</div>
					{/if}

					<button type="button" class="btn-primary w-full" onclick={submit} disabled={submitting}>
						{#if submitting}
							Sending…
						{:else}
							<Icon icon="tabler:send" class="h-4 w-4" /> Send feedback
						{/if}
					</button>
				{:else if view === 'thanks'}
					<div class="px-2 pt-2 pb-1 text-center">
						<div
							class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-ecohubs-primary"
						>
							<Icon icon="tabler:heart-handshake" class="h-7 w-7" />
						</div>
						<p class="mx-auto mb-6 max-w-xs text-sm leading-relaxed text-stone-600">
							Thanks for taking the time. It helps us make ecohubsOS better for everyone.
						</p>
						<button type="button" class="btn-secondary w-full" onclick={() => (view = 'list')}>
							<Icon icon="tabler:list" class="h-4 w-4" /> View my feedback
						</button>
					</div>
				{:else if view === 'list'}
					{#if loadingList}
						<p class="py-6 text-center text-sm text-stone-500">Loading…</p>
					{:else if items.length === 0}
						<p class="py-6 text-center text-sm text-stone-500">
							You haven't sent any feedback yet.
						</p>
					{:else}
						<ul class="flex flex-col gap-3">
							{#each items as item (item.id)}
								<li class="rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3">
									<div class="mb-1 flex items-baseline justify-between gap-2">
										<span class="text-sm font-medium text-ecohubs-text">{item.title}</span>
										<span class="font-mono text-[11px] whitespace-nowrap text-stone-500"
											>{formatDate(item.createdAt)}</span
										>
									</div>
									<p class="text-sm leading-relaxed whitespace-pre-wrap text-stone-600">
										{item.message}
									</p>
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</div>
		</div>
	</div>
{/if}
