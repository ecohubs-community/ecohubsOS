<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { auth } from '$lib/auth.svelte';
	import ContactTab from '$lib/components/profile/ContactTab.svelte';
	import ProfileTab from '$lib/components/profile/ProfileTab.svelte';
	import ProjectsTab from '$lib/components/profile/ProjectsTab.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Tab = 'profile' | 'projects' | 'contact';
	const TABS: { id: Tab; label: string }[] = [
		{ id: 'profile', label: 'Profile' },
		{ id: 'projects', label: 'Projects' },
		{ id: 'contact', label: 'Contact' }
	];

	const isTab = (v: string | null): v is Tab => TABS.some((t) => t.id === v);
	const requested = () => page.url.searchParams.get('tab');
	const startTab = (): Tab => {
		const t = requested();
		return isTab(t) ? t : 'profile';
	};

	let tab = $state<Tab>(startTab());
	// A tab is mounted the first time it opens and then kept, so unsaved edits
	// survive switching tabs.
	let opened = $state<Tab[]>([startTab()]);

	function pick(id: Tab) {
		tab = id;
		if (!opened.includes(id)) opened.push(id);
	}

	function onTabKey(e: KeyboardEvent, i: number) {
		const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		if (!step) return;
		e.preventDefault();
		const next = TABS[(i + step + TABS.length) % TABS.length];
		pick(next.id);
		document.getElementById(`tab-${next.id}`)?.focus();
	}

	const MODE_SUMMARY = {
		nobody: 'Nobody can see your details',
		request: 'On request',
		all: 'All members'
	} as const;

	const directoryLine = $derived(
		data.listed
			? 'Listed while you are active'
			: data.onboarded
				? 'Not listed while your membership isn’t active'
				: 'Listed once you finish onboarding'
	);

	let walletCopied = $state(false);
	let walletProblem = $state(false);
	let walletTimer: ReturnType<typeof setTimeout> | undefined;
	async function copyWallet() {
		if (!data.walletAddress) return;
		walletProblem = false;
		walletCopied = false;
		clearTimeout(walletTimer);
		try {
			await navigator.clipboard.writeText(data.walletAddress);
			walletCopied = true;
			walletTimer = setTimeout(() => (walletCopied = false), 2000);
		} catch {
			walletProblem = true;
		}
	}
</script>

<svelte:head><title>Your profile · ecohubsOS</title></svelte:head>

<p class="kicker mb-3">Your account</p>
<h1 class="font-serif text-[2rem] leading-tight font-medium tracking-tight sm:text-[2.5rem]">
	Your profile
</h1>
<p class="mt-2.5 max-w-[660px] text-base leading-relaxed text-stone-600">
	What other members see about you, and whether they can get in touch.
</p>

<div
	role="tablist"
	aria-label="Profile sections"
	class="mt-6 flex max-w-[1080px] border-b border-stone-200 sm:gap-2"
>
	{#each TABS as t, i (t.id)}
		<button
			type="button"
			role="tab"
			id="tab-{t.id}"
			aria-selected={tab === t.id}
			aria-controls="panel-{t.id}"
			tabindex={tab === t.id ? 0 : -1}
			onclick={() => pick(t.id)}
			onkeydown={(e) => onTabKey(e, i)}
			class="-mb-px min-h-[46px] flex-1 cursor-pointer border-b-2 px-2 text-[15px] sm:flex-none sm:px-5 {tab ===
			t.id
				? 'border-ecohubs-dark font-semibold text-ecohubs-dark'
				: 'border-transparent font-medium text-stone-600 hover:text-stone-900'}">{t.label}</button
		>
	{/each}
</div>

<div
	class="mt-6 grid max-w-[1080px] grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]"
>
	<div class="min-w-0">
		{#each TABS as t (t.id)}
			<div
				role="tabpanel"
				id="panel-{t.id}"
				aria-labelledby="tab-{t.id}"
				hidden={tab !== t.id}
				tabindex="-1"
			>
				{#if opened.includes(t.id)}
					{#if t.id === 'profile'}
						<ProfileTab
							initial={data.profile}
							fromApplication={data.fromApplication}
							ownId={data.ownId}
							avatar={data.avatar}
							initials={data.initials}
							canSetSchedulingLink={data.canSetSchedulingLink}
						/>
					{:else if t.id === 'projects'}
						<ProjectsTab initial={data.projects} ownId={data.ownId} />
					{:else}
						<ContactTab
							initial={data.contact}
							accountEmail={data.accountEmail}
							sharing={data.sharing}
							savedMode={data.contact.mode}
							ownId={data.ownId}
						/>
					{/if}
				{/if}
			</div>
		{/each}
	</div>

	<div class="flex flex-col gap-4 self-start lg:sticky lg:top-6">
		<aside aria-label="Summary" class="card p-[22px]">
			<h2 class="font-serif text-[19px] font-medium">What members see</h2>
			<dl class="mt-3.5 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2.5 text-sm leading-snug">
				<dt class="text-stone-600">Directory</dt>
				<dd>{directoryLine}</dd>
				<dt class="text-stone-600">Contact</dt>
				<dd class="font-semibold text-ecohubs-dark">{MODE_SUMMARY[data.contact.mode]}</dd>
				<dt class="text-stone-600">Projects</dt>
				<dd>{data.projects.length || 'None yet'}</dd>
			</dl>
			{#if data.openRequests > 0}
				<a
					href={resolve('/')}
					class="mt-4 flex items-center justify-between gap-2.5 rounded-[14px] bg-[#f5f2ea] px-3.5 py-3 text-sm font-semibold text-ecohubs-dark no-underline"
					>{data.openRequests} contact {data.openRequests === 1 ? 'request' : 'requests'} on Home
					<span aria-hidden="true">→</span></a
				>
			{/if}
		</aside>

		<section aria-label="Your account" class="card p-[22px]">
			<h2 class="font-serif text-[19px] font-medium">Your account</h2>
			<dl class="mt-3.5 flex flex-col gap-2.5 text-sm leading-snug">
				<div>
					<dt class="text-stone-600">Sign-in email</dt>
					<dd class="[overflow-wrap:anywhere]">{data.accountEmail}</dd>
				</div>
				{#if data.walletAddress}
					<div>
						<dt class="text-stone-600">Wallet</dt>
						<dd class="flex items-center gap-2">
							<span class="font-mono text-[13px]">{auth.shortWalletAddress}</span>
							<button
								type="button"
								class="cursor-pointer text-[13px] font-medium text-ecohubs-dark underline underline-offset-2"
								onclick={copyWallet}>{walletCopied ? 'Copied' : 'Copy'}</button
							>
						</dd>
						{#if walletProblem}
							<dd role="alert" class="mt-1 text-[13px] text-rose-800">
								Copying didn’t work. The full address is
								<span class="font-mono [overflow-wrap:anywhere]">{data.walletAddress}</span>.
							</dd>
						{/if}
					</div>
				{/if}
			</dl>
			<a
				href="https://sso.mediakular.com/if/flow/default-password-change/"
				target="_blank"
				rel="noopener noreferrer"
				class="btn-secondary mt-4 min-h-10 text-[13.5px]">Change password ↗</a
			>
		</section>
	</div>
</div>
