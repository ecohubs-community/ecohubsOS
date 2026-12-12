<script lang="ts">
	import Icon from '@iconify/svelte';
	import type { ProposalListRow } from './types';

	interface Props {
		proposals: ProposalListRow[];
		isLoading: boolean;
		error: string | null;
		canAuthor: boolean;
		statusTab: 'active' | 'past';
		typeFilter: '' | 'operational' | 'strategic' | 'constitutional';
		tagFilter: string;
		availableTags: string[];
		onTabChange: (tab: 'active' | 'past') => void;
		onTypeChange: (type: '' | 'operational' | 'strategic' | 'constitutional') => void;
		onTagChange: (tag: string) => void;
		onSelect: (id: string) => void;
		onNew: () => void;
		onProposeBlocked: () => void;
		onRefresh: () => void;
	}

	let {
		proposals,
		isLoading,
		error,
		canAuthor,
		statusTab,
		typeFilter,
		tagFilter,
		availableTags,
		onTabChange,
		onTypeChange,
		onTagChange,
		onSelect,
		onNew,
		onProposeBlocked,
		onRefresh
	}: Props = $props();

	function formatRelative(iso: string): string {
		const date = new Date(iso);
		const ms = date.getTime() - Date.now();
		const abs = Math.abs(ms);
		const day = 24 * 60 * 60 * 1000;
		const hour = 60 * 60 * 1000;
		const min = 60 * 1000;
		const inFuture = ms > 0;
		let value: string;
		if (abs >= day) value = `${Math.round(abs / day)}d`;
		else if (abs >= hour) value = `${Math.round(abs / hour)}h`;
		else if (abs >= min) value = `${Math.round(abs / min)}m`;
		else value = 'now';
		return inFuture ? `in ${value}` : `${value} ago`;
	}

	/**
	 * Status label and its `.tag` colors. Voting open is the one a member can
	 * act on, so it is the only filled one; the rest follow the status colors
	 * (emerald good, amber waiting, rose failed, stone neutral).
	 */
	function statusLabel(p: ProposalListRow): { text: string; cls: string } {
		const GOOD = 'bg-emerald-100 text-ecohubs-dark';
		const WAIT = 'bg-amber-100 text-amber-900';
		const BAD = 'bg-rose-100 text-rose-800';
		const NEUTRAL = 'bg-stone-200 text-stone-700';
		if (p.status === 'deliberating') return { text: 'Deliberating', cls: WAIT };
		if (p.status === 'active') return { text: 'Voting open', cls: 'bg-ecohubs-dark text-white' };
		if (p.status === 'ratifying') return { text: 'Ratifying', cls: WAIT };
		if (p.status === 'ratified') return { text: 'Ratified', cls: GOOD };
		if (p.status === 'withdrawn') return { text: 'Withdrawn', cls: NEUTRAL };
		// closed
		if (p.result === 'approved') return { text: 'Approved', cls: GOOD };
		if (p.result === 'rejected') return { text: 'Rejected', cls: BAD };
		if (p.result === 'needs_review') return { text: 'Needs review', cls: WAIT };
		if (p.result === 'tied') return { text: 'Tied (failed)', cls: BAD };
		return { text: 'Closed', cls: NEUTRAL };
	}

	const TAB =
		'inline-flex h-10 items-center rounded-full border px-4 text-sm font-medium transition-colors';
	const TAB_ON = 'border-ecohubs-dark bg-ecohubs-dark text-white';
	const TAB_OFF = 'border-stone-300 bg-white text-stone-800 hover:border-ecohubs-dark';
</script>

<div class="flex flex-col gap-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex gap-2" role="group" aria-label="Which proposals">
			<button
				type="button"
				class="{TAB} {statusTab === 'active' ? TAB_ON : TAB_OFF}"
				aria-pressed={statusTab === 'active'}
				onclick={() => onTabChange('active')}
			>
				Active
			</button>
			<button
				type="button"
				class="{TAB} {statusTab === 'past' ? TAB_ON : TAB_OFF}"
				aria-pressed={statusTab === 'past'}
				onclick={() => onTabChange('past')}
			>
				Past
			</button>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<select
				class="field w-auto py-2 pr-9 text-sm"
				aria-label="Filter by type"
				value={typeFilter}
				onchange={(e) =>
					onTypeChange((e.currentTarget as HTMLSelectElement).value as Props['typeFilter'])}
			>
				<option value="">All types</option>
				<option value="operational">Operational</option>
				<option value="strategic">Strategic</option>
				<option value="constitutional">Constitutional</option>
			</select>

			<select
				class="field w-auto py-2 pr-9 text-sm"
				aria-label="Filter by tag"
				value={tagFilter}
				onchange={(e) => onTagChange((e.currentTarget as HTMLSelectElement).value)}
			>
				<option value="">All tags</option>
				{#each availableTags as tag (tag)}
					<option value={tag}>{tag}</option>
				{/each}
			</select>

			<button
				type="button"
				class="inline-flex h-10 w-10 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-600 transition-colors hover:border-ecohubs-dark hover:text-ecohubs-dark"
				onclick={onRefresh}
				title="Refresh"
				aria-label="Refresh"
			>
				<Icon icon="tabler:refresh" class="h-4 w-4" />
			</button>

			<button type="button" class="btn-primary" onclick={canAuthor ? onNew : onProposeBlocked}>
				<Icon icon="tabler:plus" class="h-4 w-4" />
				New proposal
			</button>
		</div>
	</div>

	{#if error}
		<div class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
			{error}
		</div>
	{/if}

	{#if isLoading}
		<div class="card px-6 py-10 text-center text-sm text-stone-500">Loading proposals…</div>
	{:else if proposals.length === 0}
		<div class="card px-6 py-10 text-center text-sm text-stone-500">
			{statusTab === 'active' ? 'No active proposals.' : 'No past proposals.'}
		</div>
	{:else}
		<ul class="flex flex-col gap-3">
			{#each proposals as p (p.id)}
				{@const label = statusLabel(p)}
				<li>
					<button
						type="button"
						class="card flex w-full flex-col gap-3 p-4 text-left transition-colors hover:border-ecohubs-primary/50 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:p-5"
						onclick={() => onSelect(p.id)}
					>
						<div class="flex min-w-0 flex-1 flex-col gap-2">
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-serif text-lg leading-snug font-medium text-ecohubs-text"
									>{p.title}</span
								>
								{#if p.userHasVoted}
									<span class="tag gap-1 bg-emerald-100 text-ecohubs-dark">
										<Icon icon="tabler:check" class="h-3 w-3" />
										Voted
									</span>
								{/if}
							</div>
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
								<span class="tag border border-stone-200 bg-white text-stone-700">{p.type}</span>
								{#each p.tags.slice(0, 4) as tag (tag)}
									<span class="font-mono text-[11px] text-stone-500">#{tag}</span>
								{/each}
								{#if p.tags.length > 4}
									<span class="font-mono text-[11px] text-stone-500">+{p.tags.length - 4}</span>
								{/if}
							</div>
						</div>
						<div
							class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 sm:flex-col sm:items-end sm:gap-1.5"
						>
							<span class="tag {label.cls}">{label.text}</span>
							<span class="text-xs text-stone-500">
								{#if p.status === 'deliberating'}
									opens {formatRelative(p.voteOpensAt)}
								{:else if p.status === 'active'}
									closes {formatRelative(p.voteClosesAt)}
								{:else if p.status === 'ratifying' && p.ratificationEndsAt}
									ratifies {formatRelative(p.ratificationEndsAt)}
								{:else}
									closed {formatRelative(p.voteClosesAt)}
								{/if}
							</span>
							{#if p.status !== 'deliberating'}
								<span class="inline-flex items-center gap-1 font-mono text-[11px] text-stone-600">
									<Icon icon="tabler:users" class="h-3 w-3" />
									{p.votesTotal}
									{p.votesTotal === 1 ? 'vote' : 'votes'}
								</span>
							{/if}
						</div>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>
