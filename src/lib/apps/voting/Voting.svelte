<script lang="ts">
	import { auth } from '$lib/auth.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { portal } from '$lib/actions/portal';
	import { DISCORD_URL } from '$lib/contributions/contributionData';
	import { onMount, untrack } from 'svelte';
	import ProposalList from './ProposalList.svelte';
	import ProposalDetail from './ProposalDetail.svelte';
	import ProposalForm from './ProposalForm.svelte';
	import type { ProposalDetail as ProposalDetailType, ProposalListRow, TagOption } from './types';

	type View = 'list' | 'detail' | 'form';

	let view = $state<View>('list');
	let selectedId = $state<string | null>(null);

	let statusTab = $state<'active' | 'past'>('active');
	let typeFilter = $state<'' | 'operational' | 'strategic' | 'constitutional'>('');
	let tagFilter = $state('');

	let proposals = $state<ProposalListRow[]>([]);
	let isLoading = $state(false);
	let listError = $state<string | null>(null);

	let detail = $state<ProposalDetailType | null>(null);
	let detailError = $state<string | null>(null);

	let availableTags = $state<TagOption[]>([]);

	// Authorship is a role now, not an Offcoin level. Members author operational
	// proposals themselves; the strategic and constitutional types stay with
	// stewards and admins, which the form enforces on the type picker.
	//
	// Trial members still see the button — it opens an invitation to bring the
	// idea to Discord rather than vanishing, so the path forward is visible.
	const canAuthor = $derived(auth.can('proposal.create').allowed);
	const canAuthorGovernance = $derived(auth.can('proposal.create.governance').allowed);

	// Vote eligibility is resolved in ProposalDetail, next to the ballot it gates.
	let showProposeHint = $state(false);

	// Close only on the backdrop itself, so a click inside the card doesn't
	// dismiss it — avoids a stopPropagation handler on a non-interactive element.
	function closeHintOnBackdrop(e: MouseEvent) {
		if (e.target === e.currentTarget) showProposeHint = false;
	}

	async function loadList() {
		isLoading = true;
		listError = null;
		try {
			const params = new URLSearchParams();
			params.set('status', statusTab);
			if (typeFilter) params.set('type', typeFilter);
			if (tagFilter) params.set('tag', tagFilter);
			const res = await fetch(`/api/proposals?${params.toString()}`);
			if (!res.ok) throw new Error(`Failed to load proposals (${res.status})`);
			const data = await res.json();
			proposals = data.proposals;
		} catch (err) {
			listError = err instanceof Error ? err.message : 'Failed to load proposals';
		} finally {
			isLoading = false;
		}
	}

	async function loadTags() {
		try {
			const res = await fetch('/api/proposals/tags');
			if (res.ok) {
				const data = await res.json();
				availableTags = data.tags;
			}
		} catch {
			// non-critical
		}
	}

	async function loadDetail(id: string) {
		detailError = null;
		detail = null;
		try {
			const res = await fetch(`/api/proposals/${id}`);
			if (!res.ok) throw new Error(`Failed to load proposal (${res.status})`);
			const data = await res.json();
			detail = data.proposal;
		} catch (err) {
			detailError = err instanceof Error ? err.message : 'Failed to load proposal';
		}
	}

	/** Show one proposal. Only ever called from the URL effect below. */
	function showProposal(id: string) {
		selectedId = id;
		view = 'detail';
		loadDetail(id);
	}

	/** Back to the list. The $effect further down re-fetches it. */
	function showList() {
		selectedId = null;
		detail = null;
		view = 'list';
	}

	/**
	 * The open proposal lives in the URL (`/votes?proposal=ID`), so the browser's
	 * back button, a reload and a shared link all land on the same thing. These
	 * two only change the URL; the effect that reads it does the rest.
	 */
	function urlWith(id: string | null): string {
		const params = new URLSearchParams(page.url.searchParams);
		if (id) params.set('proposal', id);
		else params.delete('proposal');
		const qs = params.toString();
		return `${page.url.pathname}${qs ? `?${qs}` : ''}`;
	}

	// A normal navigation on purpose, scroll reset included: the page scrolls
	// now, so a proposal opened from far down the list should start at its top.
	function selectProposal(id: string) {
		goto(urlWith(id));
	}

	function backToList() {
		if (page.url.searchParams.has('proposal')) {
			goto(urlWith(null));
		} else {
			// The form, or a detail view the URL doesn't know about.
			showList();
		}
	}

	function openForm() {
		view = 'form';
	}

	function onProposalCreated(id: string) {
		// The list is re-fetched on the way back via the $effect.
		selectProposal(id);
	}

	async function onVoted() {
		if (selectedId) await loadDetail(selectedId);
	}

	onMount(() => {
		loadTags();
	});

	// `/votes?proposal=ID` opens that proposal: links from Home, the
	// Organization overview, Applications and the Blog all land here, and so
	// does picking one from the list. Losing the parameter (back button, "Back
	// to proposals") returns to the list. The form has no URL of its own, so it
	// is left alone when there is no parameter.
	$effect(() => {
		const id = page.url.searchParams.get('proposal');
		untrack(() => {
			if (id) {
				if (id !== selectedId || view !== 'detail') showProposal(id);
			} else if (view === 'detail') {
				showList();
			}
		});
	});

	// Drives the initial list load and re-fetches whenever filters change
	// or we navigate back to the list view.
	$effect(() => {
		statusTab;
		typeFilter;
		tagFilter;
		if (view === 'list') loadList();
	});
</script>

<div>
	{#if view === 'list'}
		<ProposalList
			{proposals}
			{isLoading}
			error={listError}
			{canAuthor}
			{statusTab}
			{typeFilter}
			{tagFilter}
			availableTags={availableTags.map((t) => t.tag)}
			onTabChange={(t) => (statusTab = t)}
			onTypeChange={(t) => (typeFilter = t)}
			onTagChange={(t) => (tagFilter = t)}
			onSelect={selectProposal}
			onNew={openForm}
			onProposeBlocked={() => (showProposeHint = true)}
			onRefresh={loadList}
		/>
	{:else if view === 'detail'}
		{#if detailError}
			<div class="card flex flex-col items-center gap-4 px-6 py-10 text-center">
				<p class="text-sm text-rose-800">{detailError}</p>
				<button type="button" class="btn-secondary" onclick={backToList}>Back to proposals</button>
			</div>
		{:else if detail}
			<ProposalDetail proposal={detail} onBack={backToList} {onVoted} />
		{:else}
			<div class="card px-6 py-10 text-center text-sm text-stone-500">Loading…</div>
		{/if}
	{:else if view === 'form'}
		<ProposalForm
			{availableTags}
			{canAuthorGovernance}
			onCancel={backToList}
			onCreated={onProposalCreated}
		/>
	{/if}
</div>

{#if showProposeHint}
	<!-- Trial members can't author yet, but the idea still has a home. This
	     points them at the discussion rather than showing them a dead end. -->
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/30 p-4"
		use:portal
		role="dialog"
		aria-modal="true"
		aria-labelledby="propose-hint-title"
		tabindex="-1"
		onclick={closeHintOnBackdrop}
		onkeydown={(e) => e.key === 'Escape' && (showProposeHint = false)}
	>
		<div class="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 sm:p-7">
			<h2 id="propose-hint-title" class="font-serif text-xl font-medium">
				Got an idea for EcoHubs?
			</h2>
			<p class="mt-3 text-[15px] leading-relaxed text-stone-600">
				We want to hear it, critiques included. Start a new discussion thread on Discord. If the
				idea fits the manifesto and vision, we'll write it up as a proposal from there.
			</p>
			<div class="mt-6 flex flex-wrap justify-end gap-2">
				<button type="button" class="btn-secondary" onclick={() => (showProposeHint = false)}>
					Close
				</button>
				<a
					class="btn-primary"
					href={DISCORD_URL}
					target="_blank"
					rel="noopener noreferrer"
					onclick={() => (showProposeHint = false)}
				>
					Open Discord
				</a>
			</div>
		</div>
	</div>
{/if}
