<script lang="ts">
	import Icon from '@iconify/svelte';
	import { goto } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import { authClient } from '$lib/auth-client';
	import { offcoin } from '$lib/offcoin.svelte';
	import { os } from '$lib/os.svelte';
	import { levelProgress } from '$lib/utils/balances.utils';
	import type { Role } from '$lib/policy';
	import logo from '$lib/assets/ecohubs-logo.svg';

	let {
		role,
		accountUrl,
		onOpenMenu
	}: {
		role: Role;
		/** The member's account page at Authentik (email, password, sessions). */
		accountUrl: string | null;
		/** Opens the sidebar on phones. */
		onOpenMenu: () => void;
	} = $props();

	const ROLE_LABEL: Record<Role, string> = {
		trial: 'Trial',
		member: 'Member',
		steward: 'Steward',
		admin: 'Admin'
	};

	let menuOpen = $state(false);
	let menuEl = $state<HTMLElement>();
	let loggingOut = $state(false);

	const name = $derived(auth.user?.displayName?.trim() || auth.user?.name || 'Member');
	const initials = $derived(
		name
			.split(/\s+/)
			.map((part) => part[0])
			.join('')
			.slice(0, 2)
			.toUpperCase()
	);
	const avatar = $derived(auth.user?.avatar || auth.user?.image || null);

	// Progress within the current level, not total XP over the next threshold:
	// see `levelProgress` for why the second reading only ever looks full or empty.
	const progress = $derived(levelProgress(offcoin.xp, offcoin.level));

	function closeOnOutside(e: MouseEvent) {
		if (menuOpen && menuEl && !menuEl.contains(e.target as Node)) menuOpen = false;
	}

	function closeOnEscape(e: KeyboardEvent) {
		if (e.key === 'Escape') menuOpen = false;
	}

	function sendFeedback() {
		menuOpen = false;
		os.openFeedback();
	}

	async function logout() {
		loggingOut = true;
		// Ask where to end the Authentik session *before* signing out: the id token
		// is looked up by user id, and after sign-out there is no session to look
		// it up with. Ending only the local session left Authentik's alive, so the
		// next sign-in was answered silently and logging out seemed not to work.
		let ssoLogoutUrl: string | null = null;
		try {
			const res = await fetch('/api/sso-logout');
			if (res.ok) ssoLogoutUrl = (await res.json()).url ?? null;
		} catch {
			// Fall through to a local-only logout.
		}
		try {
			await authClient.signOut();
			auth.clearUser();
		} catch {
			// A failed local sign-out still ends at /login.
		}
		// A full page navigation, not `goto`: the destination is another origin.
		if (ssoLogoutUrl) {
			window.location.href = ssoLogoutUrl;
			return;
		}
		goto('/login');
	}
</script>

<svelte:window onclick={closeOnOutside} onkeydown={closeOnEscape} />

<header class="sticky top-0 z-40 border-b border-stone-200 bg-white/95 backdrop-blur">
	<div class="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
		<div class="flex items-center gap-2">
			<button
				type="button"
				class="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-stone-700 hover:bg-ecohubs-ivory lg:hidden"
				aria-label="Open the menu"
				onclick={onOpenMenu}
			>
				<Icon icon="tabler:menu-2" class="h-5 w-5" />
			</button>
			<a href="/" class="flex items-center gap-2.5" aria-label="ecohubsOS home">
				<img src={logo} alt="" class="h-8 w-8" />
				<span
					class="font-serif text-2xl leading-none font-semibold tracking-tight text-ecohubs-dark"
					>ecohubs<span class="text-ecohubs-primary">OS</span></span
				>
			</a>
		</div>

		<div class="flex items-center gap-3">
			{#if offcoin.isConnected && offcoin.hasMemberData}
				<div
					class="hidden items-center gap-3.5 rounded-full bg-ecohubs-ivory py-1.5 pr-4 pl-3.5 md:flex"
					title="XP and ECO come from Puckstack for now"
				>
					<div class="flex min-w-36 flex-col gap-1.5">
						<div
							class="flex justify-between gap-3 font-mono text-[11px] leading-none text-stone-700"
						>
							<span class="font-medium text-ecohubs-dark">Level {progress.level}</span>
							<span>{offcoin.xp.toLocaleString()} / {progress.nextLevelXp.toLocaleString()} XP</span
							>
						</div>
						<div
							class="h-1.5 overflow-hidden rounded-full bg-stone-200"
							role="progressbar"
							aria-label="Progress to level {progress.level + 1}"
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={progress.percent}
						>
							<div
								class="h-full rounded-full bg-ecohubs-primary"
								style:width="{progress.percent}%"
							></div>
						</div>
					</div>
					<span class="h-6 w-px bg-stone-300"></span>
					<span class="font-mono text-[11.5px] text-stone-700"
						>{offcoin.eco.toLocaleString()} ECO</span
					>
				</div>
			{/if}

			<div class="relative" bind:this={menuEl}>
				<button
					type="button"
					class="flex items-center gap-2.5 rounded-full p-1 pr-2 hover:bg-ecohubs-ivory"
					aria-expanded={menuOpen}
					aria-haspopup="menu"
					aria-label="Your account"
					onclick={() => (menuOpen = !menuOpen)}
				>
					{#if avatar}
						<img src={avatar} alt="" class="h-9 w-9 rounded-full object-cover" />
					{:else}
						<span
							class="flex h-9 w-9 items-center justify-center rounded-full bg-ecohubs-dark text-sm font-semibold text-white"
							>{initials}</span
						>
					{/if}
					<span class="hidden flex-col items-start gap-1 leading-none sm:flex">
						<span class="text-sm font-semibold">{name}</span>
						<span
							class="tag {role === 'member' || role === 'trial'
								? 'bg-emerald-100 text-ecohubs-dark'
								: 'bg-ecohubs-dark text-white'}">{ROLE_LABEL[role]}</span
						>
					</span>
					<Icon icon="tabler:chevron-down" class="hidden h-4 w-4 text-stone-500 sm:block" />
				</button>

				{#if menuOpen}
					<div
						class="absolute top-[calc(100%+8px)] right-0 z-50 flex w-72 flex-col rounded-2xl border border-stone-200 bg-white p-2 shadow-[0_18px_40px_-18px_rgba(28,25,23,0.25)]"
						role="menu"
					>
						<div class="mb-1.5 flex items-center gap-3 border-b border-stone-100 px-3 pt-3 pb-4">
							{#if avatar}
								<img src={avatar} alt="" class="h-11 w-11 rounded-full object-cover" />
							{:else}
								<span
									class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ecohubs-dark font-semibold text-white"
									>{initials}</span
								>
							{/if}
							<div class="flex min-w-0 flex-col gap-0.5">
								<span class="truncate text-[15px] font-semibold">{name}</span>
								<span class="truncate text-[13px] text-stone-600">{auth.user?.email}</span>
								<span class="text-[12.5px] text-stone-600">{ROLE_LABEL[role]}</span>
							</div>
						</div>
						<a
							href="/profile"
							role="menuitem"
							class="rounded-xl px-3 py-2.5 text-[14.5px] font-medium hover:bg-ecohubs-ivory"
							onclick={() => (menuOpen = false)}>Your profile</a
						>
						{#if accountUrl}
							<a
								href={accountUrl}
								target="_blank"
								rel="noopener noreferrer"
								role="menuitem"
								class="flex items-center justify-between rounded-xl px-3 py-2.5 text-[14.5px] font-medium hover:bg-ecohubs-ivory"
								onclick={() => (menuOpen = false)}
								>Account settings <Icon
									icon="tabler:arrow-up-right"
									class="h-4 w-4 text-stone-500"
								/></a
							>
						{/if}
						<button
							type="button"
							role="menuitem"
							class="rounded-xl px-3 py-2.5 text-left text-[14.5px] font-medium hover:bg-ecohubs-ivory"
							onclick={sendFeedback}>Send feedback</button
						>
						<div class="mx-1 my-1.5 h-px bg-stone-100"></div>
						<button
							type="button"
							role="menuitem"
							class="rounded-xl px-3 py-2.5 text-left text-[14.5px] font-medium text-rose-800 hover:bg-rose-50 disabled:opacity-60"
							disabled={loggingOut}
							onclick={logout}>{loggingOut ? 'Logging out…' : 'Log out'}</button
						>
					</div>
				{/if}
			</div>
		</div>
	</div>
</header>
