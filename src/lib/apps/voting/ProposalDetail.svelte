<script lang="ts">
	import Icon from '@iconify/svelte';
	import MarkdownView from './MarkdownView.svelte';
	import VoteModal from './VoteModal.svelte';
	import ApplicationModal from './ApplicationModal.svelte';
	import { auth } from '$lib/auth.svelte';
	import type { ProposalDetail } from './types';

	interface Props {
		proposal: ProposalDetail;
		onBack: () => void;
		onVoted: () => void | Promise<void>;
	}

	let { proposal, onBack, onVoted }: Props = $props();

	let modalChoice = $state<string | null>(null);
	let inlineError = $state<string | null>(null);
	let applicationOpen = $state(false);

	function fmtAbsolute(iso: string): string {
		return new Date(iso).toLocaleString();
	}

	function fmtCountdown(iso: string): string {
		const ms = new Date(iso).getTime() - Date.now();
		if (ms <= 0) return 'now';
		const day = 24 * 60 * 60 * 1000;
		const hour = 60 * 60 * 1000;
		const min = 60 * 1000;
		if (ms >= day) return `${Math.round(ms / day)}d`;
		if (ms >= hour) return `${Math.round(ms / hour)}h`;
		if (ms >= min) return `${Math.round(ms / min)}m`;
		return '<1m';
	}

	const TOTAL = $derived(proposal.votesTotal);

	function pct(choice: string): number {
		if (TOTAL === 0) return 0;
		return Math.round(((proposal.votesByChoice[choice] ?? 0) / TOTAL) * 100);
	}

	// Two separate questions: is this proposal open to votes, and is *this member*
	// allowed to vote at all. Keeping them apart lets a trial member see the
	// ballot and be told why it is closed to them, rather than seeing nothing.
	const eligibility = $derived(auth.can('proposal.vote'));
	const isEligibleVoter = $derived(eligibility.allowed);
	const ineligibleReason = $derived(eligibility.allowed ? null : eligibility.message);
	// A trial member is the common case and the one with a clear end, so they
	// get a plain sentence up front; the policy's own message follows as detail.
	const isTrialBlock = $derived(!eligibility.allowed && eligibility.reason === 'needs_role');

	const canVote = $derived(
		proposal.status === 'active' && !proposal.userHasVoted && isEligibleVoter
	);

	async function submitVote(reason: string) {
		if (!modalChoice) return;
		const res = await fetch(`/api/proposals/${proposal.id}/vote`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ choice: modalChoice, reason: reason || undefined })
		});
		if (!res.ok) {
			const err = await res.json().catch(() => ({}));
			throw new Error(err.message || `Vote failed (${res.status})`);
		}
		modalChoice = null;
		await onVoted();
	}
</script>

<div class="flex flex-col gap-6">
	<button
		type="button"
		class="-ml-1 inline-flex h-10 items-center gap-1 self-start rounded-full px-2 text-sm text-stone-600 transition-colors hover:text-ecohubs-dark"
		onclick={onBack}
	>
		<Icon icon="tabler:chevron-left" class="h-4 w-4" />
		Back to proposals
	</button>

	<div>
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
			<span class="tag border border-stone-200 bg-white text-stone-700">{proposal.type}</span>
			{#each proposal.tags as tag (tag)}
				<span class="font-mono text-[11px] text-stone-500">#{tag}</span>
			{/each}
		</div>
		<h2 class="mt-3 font-serif text-2xl leading-snug font-medium tracking-tight sm:text-3xl">
			{proposal.title}
		</h2>
		<p class="mt-2 text-sm text-stone-500">
			<span>Created {fmtAbsolute(proposal.createdAt)}</span>
			{#if proposal.status === 'deliberating'}
				<span
					>· Voting opens {fmtAbsolute(proposal.voteOpensAt)} (in {fmtCountdown(
						proposal.voteOpensAt
					)})</span
				>
			{:else if proposal.status === 'active'}
				<span
					>· Voting closes {fmtAbsolute(proposal.voteClosesAt)} (in {fmtCountdown(
						proposal.voteClosesAt
					)})</span
				>
			{:else if proposal.status === 'ratifying' && proposal.ratificationEndsAt}
				<span>· Ratifies on {fmtAbsolute(proposal.ratificationEndsAt)}</span>
			{:else if proposal.status === 'withdrawn' && proposal.withdrawnAt}
				<span>· Withdrawn {fmtAbsolute(proposal.withdrawnAt)}</span>
			{:else}
				<span>· Closed {fmtAbsolute(proposal.voteClosesAt)}</span>
			{/if}
		</p>
	</div>

	{#if proposal.status === 'withdrawn'}
		<div class="flex flex-col gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-5 py-4">
			<div class="kicker inline-flex items-center gap-1.5 text-stone-700">
				<Icon icon="tabler:ban" class="h-4 w-4" />
				<span>Withdrawn by an admin</span>
			</div>
			{#if proposal.withdrawalReason}
				<p class="text-[15px] leading-relaxed whitespace-pre-wrap text-stone-800">
					{proposal.withdrawalReason}
				</p>
			{:else}
				<p class="text-sm text-stone-500 italic">No reason given.</p>
			{/if}
		</div>
	{/if}

	<section class="body-section card px-5 py-4 sm:px-6 sm:py-5">
		<MarkdownView source={proposal.body} />
	</section>

	{#if proposal.motion}
		<!-- Set apart from the description on purpose: this is the text a Yes
		     ratifies, so it must not read as more prose about the proposal. -->
		<section
			class="motion-section rounded-2xl border border-l-4 border-stone-200 border-l-ecohubs-primary bg-ecohubs-ivory px-5 py-4 sm:px-6 sm:py-5"
		>
			<h3 class="flex items-center gap-2 font-serif text-lg font-medium text-ecohubs-dark">
				<Icon icon="tabler:gavel" class="h-4 w-4" />
				Motion
			</h3>
			<p class="mt-0.5 mb-3 text-sm text-stone-600">This is the exact wording being voted on.</p>
			<MarkdownView source={proposal.motion} />
		</section>
	{/if}

	{#if proposal.linkedApplicationId}
		<button type="button" class="btn-secondary self-start" onclick={() => (applicationOpen = true)}>
			<Icon icon="tabler:file-text" class="h-4 w-4" />
			View the full application
		</button>
	{/if}

	<section class="card flex flex-col gap-4 px-5 py-5 sm:px-6">
		<h3 class="font-serif text-xl font-medium">
			{#if proposal.status === 'deliberating'}
				Voting hasn't opened yet
			{:else if proposal.status === 'active'}
				Cast your vote
			{:else if proposal.status === 'withdrawn'}
				Withdrawn, so voting was cancelled
			{:else}
				Outcome
			{/if}
		</h3>

		{#if proposal.status === 'deliberating'}
			<p class="text-sm leading-relaxed text-stone-600">
				This proposal is in its deliberation period. Discuss it in the forum or on Discord. Voting
				opens in {fmtCountdown(proposal.voteOpensAt)}.
			</p>
		{/if}

		{#if proposal.status === 'closed' || proposal.status === 'ratifying' || proposal.status === 'ratified'}
			{#if proposal.result === 'approved'}
				<p class="flex items-center gap-2 font-medium text-ecohubs-dark">
					<Icon icon="tabler:circle-check" class="h-5 w-5 shrink-0 text-ecohubs-primary" />
					<span>
						Approved{#if proposal.status === 'ratifying'}, now in its 30-day ratification period{/if}
					</span>
				</p>
			{:else if proposal.result === 'rejected'}
				<p class="flex items-center gap-2 font-medium text-rose-800">
					<Icon icon="tabler:circle-x" class="h-5 w-5 shrink-0" />
					Rejected
				</p>
			{:else if proposal.result === 'needs_review'}
				<p class="flex items-center gap-2 font-medium text-amber-900">
					<Icon icon="tabler:eye-search" class="h-5 w-5 shrink-0 text-ecohubs-accent" />
					Needs review
				</p>
			{:else if proposal.result === 'tied'}
				<p class="flex items-center gap-2 font-medium text-rose-800">
					<Icon icon="tabler:scale" class="h-5 w-5 shrink-0" />
					Tied, so the proposal failed and nothing changes.
				</p>
			{/if}
		{/if}

		{#if proposal.userHasVoted && proposal.status === 'active'}
			<p class="flex items-center gap-2 text-sm text-stone-600">
				<Icon icon="tabler:check" class="h-4 w-4 shrink-0 text-ecohubs-primary" />
				You have voted on this proposal.
			</p>
		{:else if !isEligibleVoter && proposal.status === 'active'}
			<div
				class="flex items-start gap-2.5 rounded-2xl bg-ecohubs-ivory px-4 py-3 text-sm text-stone-700"
			>
				<Icon icon="tabler:lock" class="mt-0.5 h-4 w-4 shrink-0 text-stone-500" />
				<div>
					{#if isTrialBlock}
						<p class="font-medium text-ecohubs-text">Voting opens once your trial ends.</p>
						<p class="mt-0.5 text-stone-600">{ineligibleReason}</p>
					{:else}
						<p>{ineligibleReason}</p>
					{/if}
				</div>
			</div>
		{/if}

		{#if inlineError}
			<div class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
				{inlineError}
			</div>
		{/if}

		<div class="flex flex-col gap-4 sm:gap-3">
			{#each proposal.choices as choice (choice)}
				{@const count = proposal.votesByChoice[choice] ?? 0}
				{@const percent = pct(choice)}
				<div
					class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 sm:grid-cols-[10rem_minmax(0,1fr)_7rem]"
				>
					{#if canVote}
						<button
							type="button"
							class="btn-secondary justify-start truncate sm:order-1"
							onclick={() => (modalChoice = choice)}
						>
							{choice}
						</button>
					{:else}
						<!-- Not a button when it can't be pressed: a row of greyed-out
						     buttons reads as broken, and the note above says why. -->
						<span class="truncate text-sm font-medium text-stone-800 sm:order-1">{choice}</span>
					{/if}
					<div class="text-right font-mono text-xs text-stone-600 sm:order-3">
						{count} ({percent}%)
					</div>
					<div
						class="col-span-2 h-2 overflow-hidden rounded-full bg-stone-100 sm:order-2 sm:col-span-1"
						aria-label={`${count} votes (${percent}%)`}
					>
						<div
							class="h-full rounded-full bg-ecohubs-primary transition-[width] duration-300"
							style="width: {percent}%"
						></div>
					</div>
				</div>
			{/each}
		</div>

		<p class="font-mono text-xs text-stone-500">
			{TOTAL}
			{TOTAL === 1 ? 'vote' : 'votes'} cast
		</p>
	</section>

	<section class="flex flex-col gap-3">
		<h3 class="font-serif text-xl font-medium">Voters</h3>
		{#if proposal.voters.length === 0}
			<p class="text-sm text-stone-500">No votes yet.</p>
		{:else}
			<ul class="card divide-y divide-stone-100">
				{#each proposal.voters as v (v.userId + ':' + v.votedAt)}
					<li class="px-5 py-3.5">
						<div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
							<span class="font-medium text-ecohubs-text">{v.displayName}</span>
							<span class="text-stone-600"
								>voted <strong class="font-medium">{v.choice}</strong></span
							>
							<span class="text-xs text-stone-500 sm:ml-auto">{fmtAbsolute(v.votedAt)}</span>
						</div>
						{#if v.reason}
							<p class="mt-1.5 text-sm leading-relaxed text-stone-700 italic">{v.reason}</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<VoteModal
	choice={modalChoice ?? ''}
	open={modalChoice !== null}
	onCancel={() => (modalChoice = null)}
	onConfirm={submitVote}
/>

<ApplicationModal
	applicationId={proposal.linkedApplicationId}
	open={applicationOpen}
	onClose={() => (applicationOpen = false)}
/>
