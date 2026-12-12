<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '@iconify/svelte';
	import { badges } from '$lib/badges.svelte';

	interface FeedbackItem {
		id: string;
		title: string;
		message: string;
		createdAt: string;
		acknowledgedAt: string | null;
		authorName: string;
	}

	let items = $state<FeedbackItem[]>([]);
	let isLoading = $state(true);
	let error = $state<string | null>(null);
	let filter = $state<'unacknowledged' | 'all'>('unacknowledged');
	let selectedId = $state<string | null>(null);
	let acknowledging = $state(false);
	// Separate from `error`: a failed acknowledge must not replace the inbox.
	let ackError = $state<string | null>(null);

	const selected = $derived(items.find((i) => i.id === selectedId) ?? null);
	const visible = $derived(
		filter === 'unacknowledged' ? items.filter((i) => !i.acknowledgedAt) : items
	);
	const unacknowledgedCount = $derived(items.filter((i) => !i.acknowledgedAt).length);

	onMount(fetchFeedback);

	async function fetchFeedback() {
		isLoading = true;
		error = null;
		try {
			const res = await fetch('/api/admin/feedback');
			if (!res.ok) {
				if (res.status === 403) throw new Error('Only admins can see the feedback inbox.');
				throw new Error('Could not load feedback.');
			}
			const data = await res.json();
			items = Array.isArray(data.feedback) ? data.feedback : [];
		} catch (e) {
			console.error(e);
			error = e instanceof Error ? e.message : 'Unknown error';
		} finally {
			isLoading = false;
		}
	}

	async function acknowledge(id: string) {
		if (acknowledging) return;
		acknowledging = true;
		ackError = null;
		try {
			const res = await fetch(`/api/admin/feedback/${id}`, { method: 'PATCH' });
			if (!res.ok) throw new Error('Failed to acknowledge');
			const data = await res.json();
			items = items.map((i) =>
				i.id === id
					? { ...i, acknowledgedAt: data.feedback?.acknowledgedAt ?? new Date().toISOString() }
					: i
			);
			badges.refresh();
		} catch (e) {
			console.error(e);
			ackError = e instanceof Error ? e.message : 'Could not acknowledge this.';
		} finally {
			acknowledging = false;
		}
	}

	function formatDate(iso: string) {
		return new Date(iso).toLocaleString([], {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}
</script>

{#if isLoading && items.length === 0}
	<div class="flex items-center gap-2 py-10 text-stone-600">
		<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin" />
		Loading feedback...
	</div>
{:else if error}
	<div
		class="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
		role="alert"
	>
		<Icon icon="tabler:alert-triangle" class="h-5 w-5 shrink-0" />
		{error}
	</div>
{:else if selected}
	<div class="max-w-2xl">
		<button type="button" onclick={() => (selectedId = null)} class="btn-secondary mb-5">
			<Icon icon="tabler:arrow-left" class="h-4 w-4" /> Back to the inbox
		</button>
		<article class="card p-5 sm:p-6">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div class="min-w-0">
					<h2 class="font-serif text-xl font-medium text-ecohubs-text">{selected.title}</h2>
					<p class="mt-1 text-sm text-stone-600">
						{selected.authorName} ·
						<span class="text-stone-500">{formatDate(selected.createdAt)}</span>
					</p>
				</div>
				{#if selected.acknowledgedAt}
					<span class="tag bg-emerald-100 text-ecohubs-dark">Acknowledged</span>
				{:else}
					<span class="tag bg-amber-100 text-amber-900">New</span>
				{/if}
			</div>
			<p class="mt-5 text-[15px] leading-relaxed whitespace-pre-wrap text-ecohubs-text">
				{selected.message}
			</p>
			{#if ackError}
				<p
					class="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
					role="alert"
				>
					{ackError}
				</p>
			{/if}
			{#if !selected.acknowledgedAt}
				<button
					type="button"
					onclick={() => acknowledge(selected.id)}
					disabled={acknowledging}
					class="btn-primary mt-5"
				>
					<Icon icon="tabler:check" class="h-4 w-4" />
					{acknowledging ? 'Acknowledging…' : 'Acknowledge'}
				</button>
			{/if}
		</article>
	</div>
{:else}
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<div role="group" aria-label="Filter feedback" class="flex flex-wrap gap-1.5">
			{#each [{ id: 'unacknowledged', label: 'New', count: unacknowledgedCount }, { id: 'all', label: 'All', count: items.length }] as f (f.id)}
				{@const on = filter === f.id}
				<button
					type="button"
					aria-pressed={on}
					onclick={() => (filter = f.id as 'unacknowledged' | 'all')}
					class="inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors
						{on
						? 'border-ecohubs-dark bg-ecohubs-dark text-white'
						: 'border-stone-300 bg-white text-stone-800 hover:border-ecohubs-dark'}"
				>
					{f.label}
					<span class="font-mono text-[11.5px] {on ? 'text-emerald-100' : 'text-stone-500'}"
						>{f.count}</span
					>
				</button>
			{/each}
		</div>
		<button type="button" onclick={fetchFeedback} class="btn-secondary" disabled={isLoading}>
			<Icon icon="tabler:refresh" class="h-4 w-4 {isLoading ? 'animate-spin' : ''}" />
			Refresh
		</button>
	</div>

	{#if visible.length === 0}
		<div class="card px-6 py-10 text-center text-stone-600">
			{filter === 'unacknowledged'
				? 'Nothing new. Everything has been acknowledged.'
				: 'No feedback yet.'}
		</div>
	{:else}
		<ul class="card divide-y divide-stone-100 overflow-hidden">
			{#each visible as item (item.id)}
				<li>
					<button
						type="button"
						onclick={() => {
							ackError = null;
							selectedId = item.id;
						}}
						class="group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-stone-50 sm:px-5"
					>
						<div class="min-w-0 flex-1">
							<div class="flex items-center gap-2.5">
								{#if !item.acknowledgedAt}
									<span class="h-2 w-2 shrink-0 rounded-full bg-ecohubs-accent" aria-hidden="true"
									></span>
									<span class="sr-only">New:</span>
								{:else}
									<Icon icon="tabler:check" class="h-3.5 w-3.5 shrink-0 text-stone-400" />
								{/if}
								<span class="truncate font-medium text-ecohubs-text">{item.title}</span>
							</div>
							<div class="mt-0.5 truncate text-[13px] text-stone-500">
								{item.authorName} · {formatDate(item.createdAt)}
							</div>
						</div>
						<Icon
							icon="tabler:chevron-right"
							class="h-4 w-4 shrink-0 text-stone-400 group-hover:text-ecohubs-dark"
						/>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/if}
