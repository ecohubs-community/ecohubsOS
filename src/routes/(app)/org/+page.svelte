<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { auth } from '$lib/auth.svelte';
	import TodoList from '$lib/components/home/TodoList.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
	import {
		voteTodos,
		onboardingTodos,
		emailTodos,
		confirmationTodos,
		sortTodos,
		type Todo,
		type TodoKind
	} from '$lib/todo';

	let { data } = $props();

	type Filter = 'all' | 'votes' | 'onboarding' | 'emails';

	let items = $state<Todo[]>([]);
	let loading = $state(true);
	let filter = $state<Filter>('all');

	const isAdmin = $derived(data.role === 'admin');

	// The welcome shows once per browser. Kept out of the database on purpose:
	// it is a hint, and losing it on a new device costs nothing.
	const WELCOME_KEY = 'ecohubsos:org-welcome-dismissed:v1';
	let showWelcome = $state(false);
	if (browser) {
		try {
			showWelcome = localStorage.getItem(WELCOME_KEY) !== '1';
		} catch {
			showWelcome = false;
		}
	}
	function dismissWelcome() {
		showWelcome = false;
		try {
			localStorage.setItem(WELCOME_KEY, '1');
		} catch {
			// Private mode: it will show again next time, which is fine.
		}
	}

	const FILTER_KINDS: Record<Filter, TodoKind[] | null> = {
		all: null,
		votes: ['vote', 'application'],
		onboarding: ['onboarding'],
		emails: ['email']
	};

	const filters = $derived<{ id: Filter; label: string }[]>([
		{ id: 'all', label: 'All' },
		{ id: 'votes', label: 'Votes' },
		{ id: 'onboarding', label: 'Onboarding' },
		...(isAdmin ? [{ id: 'emails' as Filter, label: 'Emails' }] : [])
	]);

	function countFor(f: Filter): number {
		const kinds = FILTER_KINDS[f];
		return kinds ? items.filter((i) => kinds.includes(i.kind)).length : items.length;
	}

	const shown = $derived.by(() => {
		const kinds = FILTER_KINDS[filter];
		return kinds ? items.filter((i) => kinds.includes(i.kind)) : items;
	});

	async function getJson<T>(url: string, key: string): Promise<T[]> {
		try {
			const res = await fetch(url);
			if (!res.ok) return [];
			return ((await res.json())[key] ?? []) as T[];
		} catch {
			return [];
		}
	}

	onMount(async () => {
		const canVote = auth.can('proposal.vote').allowed;
		const [proposals, cards, emails, apps] = await Promise.all([
			canVote ? getJson<never>('/api/proposals?status=active&unvoted=1', 'proposals') : [],
			getJson<never>('/api/onboarding-board', 'cards'),
			// Drafted emails are reviewed by admins; stewards see the cards they belong to.
			isAdmin ? getJson<never>('/api/member-emails', 'emails') : [],
			isAdmin ? getJson<never>('/api/applications', 'applications') : []
		]);
		items = sortTodos([
			...voteTodos(proposals),
			...onboardingTodos(cards),
			...emailTodos(emails),
			...confirmationTodos(apps)
		]);
		loading = false;
	});
</script>

<svelte:head><title>Overview · EcoHubs Organization · ecohubsOS</title></svelte:head>

<div class="grid max-w-6xl gap-10 xl:grid-cols-[minmax(0,1fr)_300px]">
	<div class="min-w-0">
		<PageHeader
			kicker="EcoHubs Organization"
			title="What needs doing"
			intro="Everything here comes straight from the records, so once someone has done a thing it leaves this list for everybody. Open it first to check before you start."
		/>

		{#if showWelcome}
			<div class="mb-8 rounded-3xl bg-ecohubs-deep px-7 py-6 text-white">
				<p class="kicker mb-2 text-emerald-200">Welcome to the Organization</p>
				<p class="max-w-2xl text-[15.5px] leading-relaxed text-white/85">
					As a {isAdmin ? 'admin' : 'steward'} you see a second group in the menu. This page collects
					what needs one of you: new members to welcome, buddy calls to set up{isAdmin
						? ', emails to check before they go out'
						: ''} and votes. It's shared with the other {isAdmin
						? 'admins and stewards'
						: 'stewards'}.
				</p>
				<button
					type="button"
					class="mt-4 text-sm font-medium text-emerald-200 underline-offset-4 hover:underline"
					onclick={dismissWelcome}>Got it</button
				>
			</div>
		{/if}

		<div class="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Filter">
			{#each filters as f (f.id)}
				<button
					type="button"
					role="tab"
					aria-selected={filter === f.id}
					onclick={() => (filter = f.id)}
					class="rounded-full border px-4 py-2 text-sm font-medium transition-colors {filter ===
					f.id
						? 'border-ecohubs-dark bg-ecohubs-dark text-white'
						: 'border-stone-300 bg-white text-stone-800 hover:border-ecohubs-dark'}"
				>
					{f.label}
					{#if !loading}<span class="ml-1 font-mono text-[11px] opacity-70">{countFor(f.id)}</span
						>{/if}
				</button>
			{/each}
		</div>

		<TodoList items={shown} {loading} empty="Nothing needs a steward right now." />
	</div>

	<aside class="flex flex-col gap-5">
		<div class="card p-6">
			<p class="kicker mb-3">In this section</p>
			<ul class="flex flex-col gap-2.5 text-[14.5px]">
				{#each [...data.nav.org, ...data.nav.admin].filter((i) => i.id !== 'overview') as item (item.id)}
					<li><a href={item.href} class="link">{item.label}</a></li>
				{/each}
			</ul>
		</div>
		<div class="card p-6">
			<p class="kicker mb-3">Not sure about something?</p>
			<p class="text-[14.5px] leading-relaxed text-stone-700">
				Ask the other stewards on Discord before you act on anything you're unsure of.
			</p>
		</div>
	</aside>
</div>
