<script lang="ts">
	import Icon from '@iconify/svelte';
	import { fade, slide } from 'svelte/transition';
	import { goto } from '$app/navigation';

	interface DraftWithProposal {
		id: string;
		slug: string;
		title: string;
		excerpt: string;
		author: string;
		updated_at: string;
		tags?: string[];
		proposalId: string | null;
		proposalStatus: 'none' | 'active' | 'closed';
		isApproved: boolean;
		proposalEnd?: number;
	}

	let drafts = $state<DraftWithProposal[]>([]);
	let isLoading = $state(true);
	let error = $state<string | null>(null);
	let statusMessage = $state<{ type: 'success' | 'error'; text: string } | null>(null);
	let creating = $state<string | null>(null);
	let publishing = $state<string | null>(null);

	async function loadDrafts() {
		isLoading = true;
		error = null;
		try {
			const response = await fetch('/api/blog/drafts');
			if (!response.ok) {
				throw new Error('Failed to load blog drafts');
			}
			const data = await response.json();
			drafts = data.drafts;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load blog drafts';
		} finally {
			isLoading = false;
		}
	}

	function openProposal(proposalId: string) {
		goto(`/votes?proposal=${encodeURIComponent(proposalId)}`);
	}

	function formatDate(dateString: string): string {
		try {
			return new Date(dateString).toLocaleDateString('en-US', {
				year: 'numeric',
				month: 'short',
				day: 'numeric'
			});
		} catch {
			return dateString;
		}
	}

	function formatVotingEnd(endTimestamp: number): string {
		const endDate = new Date(endTimestamp * 1000);
		const now = new Date();
		const diff = endDate.getTime() - now.getTime();

		if (diff <= 0) {
			return 'Voting ended';
		}

		const days = Math.floor(diff / (1000 * 60 * 60 * 24));
		const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

		if (days > 0) {
			return `${days} day${days > 1 ? 's' : ''} remaining`;
		}
		return `${hours} hour${hours > 1 ? 's' : ''} remaining`;
	}

	function getGhostEditUrl(draftId: string): string {
		return `https://blog.ecohubs.community/ghost/#/editor/post/${draftId}`;
	}

	function getStatusColor(status: 'none' | 'active' | 'closed', isApproved: boolean): string {
		if (status === 'none') {
			return 'bg-stone-200 text-stone-700';
		}
		if (status === 'active') {
			return 'bg-ecohubs-ivory text-ecohubs-dark';
		}
		// closed
		return isApproved ? 'bg-emerald-100 text-ecohubs-dark' : 'bg-rose-100 text-rose-800';
	}

	function getStatusLabel(status: 'none' | 'active' | 'closed', isApproved: boolean): string {
		if (status === 'none') {
			return 'No vote yet';
		}
		if (status === 'active') {
			return 'Vote open';
		}
		return isApproved ? 'Approved' : 'Rejected';
	}

	async function createProposal(draft: DraftWithProposal) {
		creating = draft.id;
		statusMessage = null;
		try {
			const response = await fetch(`/api/blog/drafts/${draft.id}/proposal`, {
				method: 'POST'
			});
			if (!response.ok) {
				const errorData = await response.json().catch(() => ({}));
				throw new Error(errorData.message || `Failed (${response.status})`);
			}
			const data = await response.json();
			drafts = drafts.map((d) =>
				d.id === draft.id
					? { ...d, proposalId: data.proposal.id, proposalStatus: 'active' as const }
					: d
			);
			statusMessage = {
				type: 'success',
				text: 'Vote opened. Members can find it on the Votes page.'
			};
		} catch (err) {
			statusMessage = {
				type: 'error',
				text: `Could not open the vote: ${err instanceof Error ? err.message : 'Unknown error'}`
			};
		} finally {
			creating = null;
		}
	}

	async function publishDraft(draft: DraftWithProposal) {
		if (!draft.proposalId) {
			statusMessage = { type: 'error', text: 'This draft has no vote yet' };
			return;
		}

		publishing = draft.id;
		statusMessage = null;

		try {
			const response = await fetch(`/api/blog/drafts/${draft.id}/publish`, {
				method: 'POST'
			});

			if (!response.ok) {
				const errorData = await response.json();
				throw new Error(errorData.message || 'Failed to publish draft');
			}

			// Remove from drafts list (it's now published)
			drafts = drafts.filter((d) => d.id !== draft.id);

			statusMessage = { type: 'success', text: `Published "${draft.title}" to the blog.` };
			publishing = null;
		} catch (err) {
			statusMessage = {
				type: 'error',
				text: `Could not publish: ${err instanceof Error ? err.message : 'Unknown error'}`
			};
			publishing = null;
		}
	}

	$effect(() => {
		loadDrafts();
	});
</script>

<div class="flex max-w-4xl flex-col gap-4">
	<div class="flex flex-col gap-3 sm:flex-row sm:items-start">
		<details class="group card min-w-0 flex-1 px-5 py-1 text-sm text-stone-600">
			<summary
				class="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 py-2 font-medium text-stone-800 [&::-webkit-details-marker]:hidden"
			>
				<span class="flex items-center gap-2">
					<Icon icon="tabler:help-circle" class="h-4 w-4 text-ecohubs-primary" />
					How publishing works
				</span>
				<Icon
					icon="tabler:chevron-down"
					class="h-4 w-4 text-stone-400 transition-transform group-open:rotate-180"
				/>
			</summary>
			<div class="space-y-2 border-t border-stone-100 pt-3 pb-4 leading-relaxed">
				<p>
					Posts are written in Ghost. Every draft there shows up below. Open a vote on a draft and
					members decide on the Votes page whether it goes out.
				</p>
				<p>When the vote closes in favor, the Publish button puts the post on the blog.</p>
			</div>
		</details>
		<a
			href="https://blog.ecohubs.community/ghost/"
			target="_blank"
			rel="noopener noreferrer"
			class="btn-primary shrink-0"
		>
			<Icon icon="tabler:pencil-plus" class="h-4 w-4" />
			Write a draft in Ghost
		</a>
	</div>

	{#if statusMessage}
		<div
			class="flex items-center gap-2 rounded-xl border py-1 pr-1 pl-3.5 text-sm {statusMessage.type ===
			'success'
				? 'border-emerald-200 bg-emerald-50 text-ecohubs-dark'
				: 'border-rose-200 bg-rose-50 text-rose-800'}"
			role="status"
			transition:fade={{ duration: 150 }}
		>
			<Icon
				icon={statusMessage.type === 'success' ? 'tabler:check' : 'tabler:alert-circle'}
				class="h-5 w-5 shrink-0"
			/>
			<span class="min-w-0 flex-1 break-words">{statusMessage.text}</span>
			<button
				type="button"
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-stone-900/5"
				onclick={() => (statusMessage = null)}
				aria-label="Dismiss"
			>
				<Icon icon="tabler:x" class="h-4 w-4" />
			</button>
		</div>
	{/if}

	<div class="space-y-3">
		{#if isLoading}
			<div class="flex items-center justify-center py-12">
				<Icon icon="tabler:loader-2" class="h-8 w-8 animate-spin text-stone-400" />
			</div>
		{:else if error}
			<div class="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-rose-800">
				<Icon icon="tabler:alert-circle" class="mx-auto mb-2 h-8 w-8" />
				<p>{error}</p>
				<button type="button" class="btn-secondary mt-4" onclick={loadDrafts}>Try again</button>
			</div>
		{:else if drafts.length === 0}
			<div class="card p-10 text-center text-stone-500">
				<Icon icon="tabler:file-text" class="mx-auto mb-2 h-10 w-10 text-stone-400" />
				<p class="text-stone-700">No drafts right now.</p>
				<p class="mt-1 text-sm">Drafts you save in Ghost show up here.</p>
			</div>
		{:else}
			{#each drafts as draft (draft.id)}
				<article
					class="card p-4 transition-colors hover:border-ecohubs-primary/50 md:p-5"
					transition:slide
				>
					<div class="mb-3">
						<div class="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
							<h3 class="font-serif text-lg font-medium text-ecohubs-text">{draft.title}</h3>
							<span class="tag {getStatusColor(draft.proposalStatus, draft.isApproved)}">
								{getStatusLabel(draft.proposalStatus, draft.isApproved)}
							</span>
						</div>
						<p class="text-[13px] text-stone-500">
							By {draft.author} · Updated {formatDate(draft.updated_at)}
						</p>
						{#if draft.proposalStatus === 'active' && draft.proposalEnd}
							<p class="mt-1 flex items-center gap-1 font-mono text-[11px] text-stone-500">
								<Icon icon="tabler:clock" class="h-3.5 w-3.5" />
								{formatVotingEnd(draft.proposalEnd)}
							</p>
						{/if}
					</div>

					{#if draft.excerpt}
						<p class="mb-3 line-clamp-2 text-sm leading-relaxed text-stone-600">{draft.excerpt}</p>
					{/if}

					{#if draft.tags && draft.tags.length > 0}
						<div class="mb-4 flex flex-wrap gap-1.5">
							{#each draft.tags as tag (tag)}
								<span class="tag bg-stone-100 text-stone-600">{tag}</span>
							{/each}
						</div>
					{/if}

					<div class="flex flex-wrap gap-2">
						<a
							href={getGhostEditUrl(draft.id)}
							target="_blank"
							rel="noopener noreferrer"
							class="btn-secondary"
						>
							<Icon icon="tabler:edit" class="h-4 w-4" />
							Edit in Ghost
						</a>
						{#if draft.proposalStatus === 'none'}
							<button
								type="button"
								onclick={() => createProposal(draft)}
								disabled={creating !== null}
								class="btn-primary"
							>
								{#if creating === draft.id}
									<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
									Opening…
								{:else}
									<Icon icon="tabler:file-plus" class="h-4 w-4" />
									Open a vote
								{/if}
							</button>
						{:else if draft.proposalId}
							<button
								type="button"
								onclick={() => draft.proposalId && openProposal(draft.proposalId)}
								class="btn-secondary"
							>
								<Icon icon="tabler:checkbox" class="h-4 w-4" />
								View the vote
							</button>
						{/if}

						{#if draft.isApproved && draft.proposalStatus === 'closed'}
							<button
								type="button"
								onclick={() => publishDraft(draft)}
								disabled={publishing !== null}
								class="btn-primary"
							>
								{#if publishing === draft.id}
									<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
									Publishing…
								{:else}
									<Icon icon="tabler:send" class="h-4 w-4" />
									Publish
								{/if}
							</button>
						{/if}
					</div>
				</article>
			{/each}
		{/if}
	</div>
</div>
