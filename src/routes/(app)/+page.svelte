<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { auth } from '$lib/auth.svelte';
	import { wayfinder } from '$lib/wayfinder.svelte';
	import { WAYFINDER_VIDEOS } from '$lib/wayfinder/videos';
	import TodoList from '$lib/components/home/TodoList.svelte';
	import ContactAnswered from '$lib/components/home/ContactAnswered.svelte';
	import ThanksCard from '$lib/components/thanks/ThanksCard.svelte';
	import ThanksForm from '$lib/components/thanks/ThanksForm.svelte';
	import { formatDay } from '$lib/members';
	import {
		voteTodos,
		learnTodo,
		profileTodo,
		contactTodos,
		taskTodos,
		sortTodos,
		daysAgo,
		type ProposalSummary
	} from '$lib/todo';

	let { data } = $props();

	interface Decided {
		id: string;
		title: string;
		status: string;
		result: string | null;
		voteClosesAt: string | null;
	}

	let proposals = $state<ProposalSummary[]>([]);
	let decided = $state<Decided[]>([]);
	let loading = $state(true);
	let thanking = $state(false);

	const firstName = $derived(
		(auth.user?.displayName?.trim() || auth.user?.name || '').split(/\s+/)[0] || 'there'
	);
	const canVote = $derived(auth.user ? auth.can('proposal.vote').allowed : false);
	const isOrg = $derived(data.nav.org.length > 0);

	const nextVideo = $derived(
		wayfinder.loaded ? (WAYFINDER_VIDEOS.find((v) => !wayfinder.hasWatched(v.id)) ?? null) : null
	);

	// Requests answered here leave the list; their confirmation shows above it.
	let answered = $state<{ requestId: string; first: string; accepted: boolean }[]>([]);
	const openRequests = $derived(
		data.contactRequests.filter((r) => !answered.some((a) => a.requestId === r.id))
	);

	const todos = $derived(
		sortTodos([
			...(canVote ? voteTodos(proposals) : []),
			...taskTodos(data.taskTodos),
			...contactTodos(openRequests, data.contactMode, formatDay),
			...learnTodo(nextVideo),
			...(auth.user ? profileTodo({ avatar: auth.user.avatar, bio: auth.user.bio }) : [])
		])
	);

	const CONTACT_SUMMARY = {
		nobody: 'Not shared',
		request: 'On request',
		all: 'All members'
	} as const;

	const RESULT_LABEL: Record<string, string> = {
		approved: 'Approved',
		rejected: 'Not approved',
		needs_review: 'Needs review',
		tied: 'Tied'
	};

	onMount(async () => {
		try {
			const [open, past] = await Promise.all([
				fetch('/api/proposals?status=active&unvoted=1'),
				fetch('/api/proposals?status=past')
			]);
			if (open.ok) proposals = (await open.json()).proposals ?? [];
			if (past.ok) {
				const all: Decided[] = (await past.json()).proposals ?? [];
				decided = all
					.filter((p) => p.status !== 'withdrawn')
					.sort((a, b) => (b.voteClosesAt ?? '').localeCompare(a.voteClosesAt ?? ''))
					.slice(0, 3);
			}
		} catch (e) {
			console.error('Failed to load Home:', e);
		} finally {
			loading = false;
		}
	});
</script>

<svelte:head><title>Home · ecohubsOS</title></svelte:head>

<div class="grid max-w-6xl gap-10 xl:grid-cols-[minmax(0,1fr)_320px]">
	<div class="min-w-0">
		<p class="kicker mb-3">Home</p>
		<h1 class="font-serif text-[2.6rem] leading-tight font-medium tracking-tight">
			Hello, <span class="story text-ecohubs-dark">{firstName}</span>
		</h1>
		<p class="mt-2.5 max-w-2xl text-base leading-relaxed text-stone-600">
			Here's what's waiting on you. Everything else is in the menu on the left.
		</p>

		<section class="mt-9" aria-labelledby="waiting">
			<h2 id="waiting" class="mb-4 font-serif text-2xl font-medium">Waiting on you</h2>
			{#if !canVote && auth.user}
				<p
					class="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[14.5px] leading-relaxed text-amber-950"
				>
					You can read every proposal now. Voting opens once your trial ends and you become a
					member.
				</p>
			{/if}
			{#if answered.length > 0}
				<div class="mb-4 flex flex-col gap-2.5">
					{#each answered as a (a.requestId)}
						<ContactAnswered first={a.first} accepted={a.accepted} />
					{/each}
				</div>
			{/if}
			<TodoList
				items={todos}
				{loading}
				empty="You're all caught up."
				oncontactanswer={(requestId, first, accepted) =>
					(answered = [...answered, { requestId, first, accepted }])}
			/>
		</section>

		{#if data.thanks}
			<section class="mt-12" aria-labelledby="thanks">
				<div class="mb-2 flex items-baseline justify-between gap-4">
					<h2 id="thanks" class="font-serif text-2xl font-medium">Thanks</h2>
					<button type="button" class="link text-sm" onclick={() => (thanking = true)}
						>Thank someone</button
					>
				</div>
				{#if data.thanks.recent.length > 0}
					<p class="mb-4 text-[14.5px] leading-relaxed text-stone-600">
						What members thanked each other for in the last two weeks. Everyone in EcoHubs can see
						these.
					</p>
					<ul class="grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-3">
						{#each data.thanks.recent as t (t.id)}
							<li class="flex">
								<ThanksCard
									thanks={t}
									now={new Date(data.thanks.now)}
									canHide={data.thanks.canHide}
								/>
							</li>
						{/each}
					</ul>
					<p class="mt-3 text-[13px] text-ecohubs-muted">
						Each thank-you is also posted on Discord, in the channel where new tasks appear.
					</p>
				{:else}
					<p class="text-[14.5px] leading-relaxed text-stone-600">
						No thank-yous in the last two weeks. Did someone help you? Tell them.
					</p>
				{/if}
			</section>
		{/if}

		{#if decided.length > 0}
			<section class="mt-12" aria-labelledby="decided">
				<div class="mb-4 flex items-baseline justify-between gap-4">
					<h2 id="decided" class="font-serif text-2xl font-medium">Recently decided</h2>
					<a href="/votes" class="link text-sm">All votes</a>
				</div>
				<ul class="card divide-y divide-stone-100">
					{#each decided as p (p.id)}
						<li>
							<a
								href="/votes?proposal={encodeURIComponent(p.id)}"
								class="flex items-center justify-between gap-4 px-6 py-4 hover:bg-stone-50"
							>
								<span class="min-w-0">
									<span class="block truncate font-medium">{p.title}</span>
									{#if p.voteClosesAt}
										<span class="text-[13px] text-stone-500">Closed {daysAgo(p.voteClosesAt)}</span>
									{/if}
								</span>
								<span
									class="tag shrink-0 {p.result === 'approved'
										? 'bg-emerald-100 text-ecohubs-dark'
										: 'bg-stone-200 text-stone-700'}"
									>{RESULT_LABEL[p.result ?? ''] ?? 'Closed'}</span
								>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>

	<aside class="flex flex-col gap-5">
		<div class="card p-6">
			<p class="kicker mb-3">Your membership</p>
			<dl class="flex flex-col gap-3 text-[14.5px]">
				<div class="flex justify-between gap-4">
					<dt class="text-stone-600">Role</dt>
					<dd class="font-medium capitalize">{data.role}</dd>
				</div>
				<div class="flex justify-between gap-4">
					<dt class="text-stone-600">Level</dt>
					<dd class="font-medium">{data.balances.level}</dd>
				</div>
				<div class="flex justify-between gap-4">
					<dt class="text-stone-600">XP · ECO</dt>
					<dd class="font-mono text-[13px]">
						{data.balances.xp.toLocaleString()} · {data.balances.eco.toLocaleString()}
					</dd>
				</div>
				{#if data.thanks}
					<div class="flex justify-between gap-4">
						<dt class="text-stone-600">Thanks received</dt>
						<dd class="font-medium">{data.thanks.received}</dd>
					</div>
				{/if}
				{#if data.contactMode}
					<div class="flex justify-between gap-4">
						<dt class="text-stone-600">Contact</dt>
						<dd class="font-medium">{CONTACT_SUMMARY[data.contactMode]}</dd>
					</div>
				{/if}
				<div class="flex justify-between gap-4">
					<dt class="text-stone-600">Videos watched</dt>
					<dd class="font-medium">{wayfinder.watchedCount} of {wayfinder.total}</dd>
				</div>
			</dl>
			<div class="mt-5 flex flex-col gap-2 border-t border-stone-100 pt-4 text-[14.5px]">
				<a href="/profile" class="link">Edit your profile</a>
				<a href={resolve('/(app)/tasks')} class="link">Find a task</a>
			</div>
		</div>

		{#if isOrg}
			<a href="/org" class="card block p-6 hover:border-ecohubs-primary/50">
				<p class="kicker mb-2 text-ecohubs-dark">EcoHubs Organization</p>
				<p class="text-[15px] leading-relaxed text-stone-700">
					Onboarding, emails and rewards that need a steward are on the Organization overview.
				</p>
				<span class="link mt-3 inline-block text-sm">Open the overview</span>
			</a>
		{/if}
	</aside>
</div>

{#if thanking && data.thanks}
	<ThanksForm
		people={data.thanks.people}
		giving={data.thanks.giving}
		onclose={() => (thanking = false)}
	/>
{/if}
