<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import Icon from '@iconify/svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import { badges } from '$lib/badges.svelte';
	import {
		type OnboardingCard as Card,
		type DraftEmail,
		emailKindMeta,
		STAGE_META,
		BOARD_COLUMNS,
		PARKED_STAGES,
		boardColumn
	} from './types';
	import OnboardingCard from './OnboardingCard.svelte';
	import MemberDetailModal from './MemberDetailModal.svelte';
	import DraftEmailCard from './DraftEmailCard.svelte';
	import DraftEmailModal from './DraftEmailModal.svelte';

	let cards = $state<Card[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let selectedId = $state<string | null>(null);
	let backfilling = $state(false);
	let notice = $state<string | null>(null);

	let drafts = $state<DraftEmail[]>([]);
	let draftsLoaded = $state(false);
	let selectedDraft = $state<DraftEmail | null>(null);
	let showDrafts = $state(false);

	// Most urgent first: a suspension notice must not sit behind three
	// "we've missed you" nudges — the member it concerns is locked out.
	const sortedDrafts = $derived(
		[...drafts].sort((a, b) => emailKindMeta(a.kind).urgency - emailKindMeta(b.kind).urgency)
	);

	// "A suspension notice for Ana, an inactivity nudge for Jo and 2 more."
	const draftSummary = $derived.by(() => {
		const shown = sortedDrafts.slice(0, 3).map((d) => {
			const label = emailKindMeta(d.kind).label.toLowerCase();
			const article = /^[aeiou]/.test(label) ? 'an' : 'a';
			return `${article} ${label} for ${d.displayName}`;
		});
		const rest = sortedDrafts.length - shown.length;
		if (rest > 0) shown.push(`${rest} more`);
		const text =
			shown.length <= 1
				? (shown[0] ?? '')
				: `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
		return text ? `${text[0].toUpperCase()}${text.slice(1)}.` : '';
	});

	const columns = $derived(
		BOARD_COLUMNS.map((stage) => ({
			stage,
			meta: STAGE_META[stage],
			cards: cards.filter((c) => boardColumn(c) === stage)
		}))
	);

	const parked = $derived(
		PARKED_STAGES.map((stage) => ({
			stage,
			meta: STAGE_META[stage],
			cards: cards.filter((c) => c.stage === stage)
		}))
	);

	async function loadDrafts() {
		// Drafted emails are for admins; the API refuses everyone else.
		if (!auth.isAdmin) {
			draftsLoaded = true;
			return;
		}
		try {
			const res = await fetch('/api/member-emails');
			if (res.ok) {
				const data = await res.json();
				drafts = Array.isArray(data.emails) ? data.emails : [];
			}
		} catch {
			// Non-critical: the board itself still works without the queue.
		} finally {
			draftsLoaded = true;
		}
	}

	async function load() {
		loading = true;
		error = null;
		try {
			const res = await fetch('/api/onboarding-board');
			if (!res.ok) throw new Error('Could not load the board');
			const data = await res.json();
			cards = data.cards ?? [];
			await loadDrafts();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not load the board';
		} finally {
			loading = false;
		}
	}

	async function backfill() {
		if (backfilling) return;
		backfilling = true;
		try {
			await fetch('/api/admin/onboarding-backfill', { method: 'POST' });
			await load();
			badges.refresh();
		} finally {
			backfilling = false;
		}
	}

	function onUpdated() {
		load();
		badges.refresh();
	}

	function onDraftHandled() {
		loadDrafts();
		badges.refresh();
	}

	// --- Deep links: ?card=ID opens a member, ?email=ID opens a drafted email ---

	function setParam(key: 'card' | 'email', value: string | null) {
		const url = new URL(page.url);
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
		if (url.href === page.url.href) return;
		// Same page, only the query changes, so there is no route to resolve().
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(url, page.state);
	}

	function openCard(id: string) {
		notice = null;
		selectedId = id;
		setParam('card', id);
	}

	function closeCard() {
		selectedId = null;
		setParam('card', null);
	}

	function openDraft(draft: DraftEmail) {
		notice = null;
		selectedDraft = draft;
		setParam('email', draft.id);
	}

	function closeDraft() {
		selectedDraft = null;
		setParam('email', null);
	}

	function readDrafts() {
		if (sortedDrafts.length === 1) openDraft(sortedDrafts[0]);
		else showDrafts = !showDrafts;
	}

	const cardParam = $derived(page.url.searchParams.get('card'));
	const emailParam = $derived(page.url.searchParams.get('email'));

	$effect(() => {
		const id = cardParam;
		if (id) untrack(() => (selectedId = id));
	});

	$effect(() => {
		const id = emailParam;
		if (!id || !draftsLoaded || !auth.isAdmin) return;
		untrack(() => {
			if (selectedDraft?.id === id) return;
			const draft = drafts.find((d) => d.id === id);
			if (draft) {
				selectedDraft = draft;
			} else {
				// Check before acting: someone may have dealt with it since the link was made.
				notice = 'That email is no longer waiting. Someone already sent it or decided not to.';
				setParam('email', null);
			}
		});
	});

	onMount(load);
</script>

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-end gap-2">
		{#if auth.isAdmin}
			<button
				type="button"
				onclick={backfill}
				disabled={backfilling}
				class="btn-secondary"
				title="Create cards for members who were accepted before this board existed"
			>
				<Icon icon="tabler:database-import" class="h-4 w-4 {backfilling ? 'animate-pulse' : ''}" />
				Add existing members
			</button>
		{/if}
		<button type="button" onclick={load} class="btn-secondary">
			<Icon icon="tabler:refresh" class="h-4 w-4 {loading ? 'animate-spin' : ''}" />
			Refresh
		</button>
	</div>

	{#if notice}
		<div
			class="flex items-start justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700"
			role="status"
		>
			<span>{notice}</span>
			<button
				type="button"
				onclick={() => (notice = null)}
				class="-m-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone-500 hover:text-ecohubs-text"
				aria-label="Dismiss"
			>
				<Icon icon="tabler:x" class="h-4 w-4" />
			</button>
		</div>
	{/if}

	{#if auth.isAdmin && sortedDrafts.length > 0}
		<!-- Emails the system drafted and nobody has decided on yet. A to-do, not a
		     pipeline stage, and a member is waiting on the other end of each one. -->
		<section class="rounded-[18px] border border-amber-200 bg-amber-50 px-5 py-4">
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="min-w-0 space-y-1">
					<h2 class="text-[15px] font-semibold text-ecohubs-text">
						{sortedDrafts.length === 1
							? '1 email is waiting for an admin to read it'
							: `${sortedDrafts.length} emails are waiting for an admin to read them`}
					</h2>
					<p class="text-sm text-stone-600">
						{draftSummary} Nothing is sent until you press send.
					</p>
				</div>
				<button
					type="button"
					onclick={readDrafts}
					class="btn-primary"
					aria-expanded={sortedDrafts.length > 1 ? showDrafts : undefined}
				>
					{sortedDrafts.length === 1 ? 'Read it' : showDrafts ? 'Hide the list' : 'Read them'}
				</button>
			</div>
			{#if showDrafts && sortedDrafts.length > 1}
				<div class="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
					{#each sortedDrafts as draft (draft.id)}
						<DraftEmailCard {draft} onclick={() => openDraft(draft)} />
					{/each}
				</div>
			{/if}
		</section>
	{/if}

	{#if loading && cards.length === 0}
		<div class="flex items-center justify-center gap-2 py-16 text-sm text-stone-500" role="status">
			<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin text-stone-400" />
			Loading the board…
		</div>
	{:else if error}
		<div class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
			{error}
		</div>
	{:else if cards.length === 0}
		<div class="card flex flex-col items-center gap-2 px-6 py-12 text-center">
			<Icon icon="tabler:users-group" class="h-10 w-10 text-stone-300" />
			<p class="text-sm text-stone-600">Nobody is being onboarded right now.</p>
			{#if auth.isAdmin}
				<p class="text-sm text-stone-500">
					Use “Add existing members” to bring in people who were accepted earlier.
				</p>
			{/if}
		</div>
	{:else}
		<!-- On phones the columns stack; from md up they sit side by side and
		     scroll sideways if the page is narrower than the board. -->
		<div class="md:-mx-1 md:overflow-x-auto md:px-1 md:pb-1.5">
			<div class="grid grid-cols-1 gap-3 md:min-w-[1060px] md:grid-cols-5">
				{#each columns as col (col.stage)}
					<section
						class="flex flex-col gap-2.5 rounded-[18px] bg-ecohubs-ivory p-3"
						aria-label={col.meta.label}
					>
						<div class="px-1 pt-1">
							<div class="flex items-center justify-between gap-2">
								<h2 class="text-[14.5px] font-semibold text-ecohubs-text">{col.meta.label}</h2>
								<span
									class="rounded-full bg-white px-2 py-0.5 font-mono text-[11.5px] text-stone-700"
								>
									{col.cards.length}
								</span>
							</div>
							<p class="mt-1 text-[12.5px] leading-snug text-stone-600">{col.meta.hint}</p>
						</div>
						<div class="flex flex-col gap-2.5 md:max-h-[44rem] md:overflow-y-auto">
							{#each col.cards as card (card.id)}
								<OnboardingCard
									{card}
									selected={selectedId === card.id}
									onclick={() => openCard(card.id)}
								/>
							{:else}
								<p class="px-1 py-3 text-center text-[12.5px] text-stone-500">Nobody here.</p>
							{/each}
						</div>
					</section>
				{/each}
			</div>
		</div>

		<section>
			<h2 class="mb-3 font-serif text-[22px] font-medium text-ecohubs-text">Parked</h2>
			<div class="flex flex-wrap gap-3">
				{#each parked as group (group.stage)}
					<div class="card min-w-0 flex-[1_1_320px] px-5 py-4">
						<h3 class="text-[14.5px] font-semibold text-ecohubs-text">
							{group.meta.label}
							<span class="ml-1 font-mono text-[11.5px] font-normal text-stone-600">
								{group.cards.length}
							</span>
						</h3>
						<p class="mt-1.5 text-[13.5px] text-stone-600">{group.meta.hint}</p>
						{#if group.cards.length > 0}
							<div class="mt-3 grid gap-2 sm:grid-cols-2">
								{#each group.cards as card (card.id)}
									<OnboardingCard
										{card}
										selected={selectedId === card.id}
										onclick={() => openCard(card.id)}
									/>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>

{#if selectedDraft}
	{#key selectedDraft.id}
		<DraftEmailModal draft={selectedDraft} onClose={closeDraft} onDone={onDraftHandled} />
	{/key}
{/if}

{#if selectedId}
	{#key selectedId}
		<MemberDetailModal onboardingId={selectedId} onClose={closeCard} {onUpdated} />
	{/key}
{/if}
