<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import { offcoin } from '$lib/offcoin.svelte';
	import { badges } from '$lib/badges.svelte';
	import { wayfinder } from '$lib/wayfinder.svelte';
	import { activeNavId } from '$lib/nav';
	import TopBar from '$lib/components/shell/TopBar.svelte';
	import Sidebar from '$lib/components/shell/Sidebar.svelte';
	import FeedbackWidget from '$lib/components/FeedbackWidget.svelte';

	let { data, children } = $props();

	let menuOpen = $state(false);

	// Hand the server's view of the member to the client stores once per load.
	$effect(() => {
		auth.setUser(data.user);
		offcoin.initFromServer(data.user.puckstackUserId);
		wayfinder.load();
	});

	// Counts in the sidebar. Refreshed on every page change, so finishing
	// something on one page clears its count by the time you look again.
	afterNavigate(() => {
		badges.refresh();
	});

	const activeId = $derived(activeNavId(page.url.pathname));
</script>

<div class="min-h-screen bg-ecohubs-base">
	<a
		href="#main"
		class="sr-only rounded-full bg-ecohubs-dark px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60]"
		>Skip to content</a
	>
	<TopBar role={data.role} accountUrl={data.accountUrl} onOpenMenu={() => (menuOpen = true)} />
	<div class="flex">
		<Sidebar nav={data.nav} {activeId} open={menuOpen} onClose={() => (menuOpen = false)} />
		<main id="main" class="min-w-0 flex-1 px-4 pt-8 pb-16 sm:px-8 lg:px-10 lg:pt-10">
			{@render children()}
		</main>
	</div>
</div>

<FeedbackWidget />
