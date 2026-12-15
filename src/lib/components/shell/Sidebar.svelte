<script lang="ts">
	import Icon from '@iconify/svelte';
	import type { NavItem } from '$lib/nav';
	import { PUBLIC_SITE_URL } from '$lib/nav';
	import { badges } from '$lib/badges.svelte';

	let {
		nav,
		activeId,
		open,
		onClose
	}: {
		nav: { main: NavItem[]; tools: NavItem[]; org: NavItem[]; admin: NavItem[] };
		activeId: string | null;
		/** Phones only: whether the slide-out menu is showing. */
		open: boolean;
		onClose: () => void;
	} = $props();

	// Sidebar entries that have a count, mapped onto the badge store's keys
	// (which still use the old app ids).
	const BADGE_KEY: Record<string, string> = {
		votes: 'voting',
		applications: 'membership-manager',
		learn: 'wayfinder',
		tasks: 'tasks',
		blog: 'blog-manager',
		onboarding: 'member-onboarding',
		feedback: 'feedback-admin',
		logs: 'admin-logs'
	};

	function count(id: string): number {
		const key = BADGE_KEY[id];
		return key ? badges.getCount(key) : 0;
	}

	// Things that need someone, as against counts that are only information.
	// These get the dark badge.
	const URGENT = new Set(['votes', 'applications', 'onboarding', 'tasks']);
</script>

{#snippet link(item: NavItem)}
	{@const n = count(item.id)}
	<a
		href={item.href}
		target={item.external ? '_blank' : undefined}
		rel={item.external ? 'noopener noreferrer' : undefined}
		aria-current={item.id === activeId ? 'page' : undefined}
		onclick={onClose}
		class="flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 py-2 text-[14.5px] transition-colors
			{item.id === activeId
			? 'bg-ecohubs-ivory font-semibold text-ecohubs-dark'
			: 'font-medium text-stone-800 hover:bg-stone-100'}"
	>
		<span class="flex items-center gap-1.5">
			{item.label}
			{#if item.external}
				<Icon
					icon="tabler:arrow-up-right"
					class="h-3.5 w-3.5 text-stone-500"
					aria-label="(opens in a new tab)"
				/>
			{/if}
		</span>
		{#if n > 0}
			<span
				class="rounded-full px-2 py-0.5 font-mono text-[11px] {URGENT.has(item.id)
					? 'bg-ecohubs-dark text-white'
					: 'bg-stone-200 text-stone-700'}">{n > 99 ? '99+' : n}</span
			>
		{/if}
	</a>
{/snippet}

{#snippet body()}
	<nav aria-label="Main" class="flex flex-col gap-6 px-3.5 pt-5 pb-6">
		<div class="flex flex-col gap-0.5">
			{#each nav.main as item (item.id)}
				{@render link(item)}
			{/each}
		</div>

		{#if nav.tools.length > 0}
			<div class="flex flex-col gap-0.5">
				<p class="kicker mb-1.5 px-3 text-[10.5px]">Your tools</p>
				{#each nav.tools as item (item.id)}
					{@render link(item)}
				{/each}
			</div>
		{/if}

		{#if nav.org.length > 0 || nav.admin.length > 0}
			<div class="flex flex-col gap-0.5 border-t border-stone-200 pt-5">
				<p class="kicker mb-1.5 px-3 text-[10.5px] text-ecohubs-dark">EcoHubs Organization</p>
				{#each nav.org as item (item.id)}
					{@render link(item)}
				{/each}
				{#if nav.admin.length > 0}
					<p class="kicker mt-3 mb-1.5 px-3 text-[10px] text-amber-800">Admins</p>
					{#each nav.admin as item (item.id)}
						{@render link(item)}
					{/each}
				{/if}
			</div>
		{/if}

		<a
			href={PUBLIC_SITE_URL}
			target="_blank"
			rel="noopener noreferrer"
			class="mt-2 flex items-center gap-1.5 px-3 text-[13.5px] text-stone-600 hover:text-ecohubs-dark"
		>
			ecohubs.community <Icon icon="tabler:arrow-up-right" class="h-3.5 w-3.5" />
		</a>
	</nav>
{/snippet}

<!-- Wide screens: a fixed column beside the page. -->
<aside
	class="sticky top-16 hidden h-[calc(100vh-4rem)] w-62 shrink-0 overflow-y-auto border-r border-stone-200 bg-white lg:block"
>
	{@render body()}
</aside>

<!-- Phones and tablets: the same list, sliding in from the left. -->
{#if open}
	<div class="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
		<button
			type="button"
			class="absolute inset-0 bg-stone-900/30"
			aria-label="Close the menu"
			onclick={onClose}
		></button>
		<div class="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto bg-white shadow-xl">
			<div class="flex h-16 items-center justify-end border-b border-stone-200 px-3">
				<button
					type="button"
					class="flex h-11 w-11 items-center justify-center rounded-full text-stone-700 hover:bg-ecohubs-ivory"
					aria-label="Close the menu"
					onclick={onClose}
				>
					<Icon icon="tabler:x" class="h-5 w-5" />
				</button>
			</div>
			{@render body()}
		</div>
	</div>
{/if}
