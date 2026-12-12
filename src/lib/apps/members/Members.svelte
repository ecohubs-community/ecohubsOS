<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import Icon from '@iconify/svelte';
	import OnboardingDetails from './OnboardingDetails.svelte';
	import { resolveRole, type Role } from '$lib/policy';
	import { completionRequiredSubstepIds } from '$lib/onboarding/stepManager';
	import { DEFAULT_DIR, sortMembers, type SortDir, type SortKey } from './sort';

	type OnboardingStatus = 'Complete' | 'In Progress' | 'Not Started' | 'Pending Login';
	type OnboardingFilter = 'All' | 'Not Started' | 'In Progress' | 'Complete';

	/**
	 * Where someone stands, as one value. `pendingLogin` people were accepted
	 * but have no account yet, so they carry no membership status of their own.
	 */
	type Status = 'active' | 'standby' | 'pending' | 'left';
	type StatusFilter = 'all' | Status;

	const STATUS_META: Record<Status, { label: string; tag: string }> = {
		active: { label: 'Active', tag: 'bg-emerald-100 text-ecohubs-dark' },
		standby: { label: 'Standby', tag: 'bg-amber-100 text-amber-900' },
		pending: { label: 'Not logged in', tag: 'bg-stone-200 text-stone-700' },
		left: { label: 'Left', tag: 'bg-rose-100 text-rose-800' }
	};

	const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
		{ id: 'all', label: 'All' },
		{ id: 'active', label: 'Active' },
		{ id: 'standby', label: 'Standby' },
		{ id: 'pending', label: 'Not logged in yet' },
		{ id: 'left', label: 'Left' }
	];

	const ONBOARDING_FILTERS: { id: OnboardingFilter; label: string }[] = [
		{ id: 'All', label: 'Any onboarding' },
		{ id: 'Not Started', label: 'Not started' },
		{ id: 'In Progress', label: 'In progress' },
		{ id: 'Complete', label: 'Done' }
	];

	/**
	 * Role is the absence or presence of a group, so trial has no badge of its
	 * own in `groups` — it has to be derived. Showing it matters: trial is the
	 * level where the inactivity timer runs shortest.
	 */
	const ROLE_LABEL: Record<Role, string> = {
		trial: 'Trial',
		member: 'Member',
		steward: 'Steward',
		admin: 'Admin'
	};

	interface Member {
		id: string;
		name: string;
		email: string;
		groups: string[];
		membershipStatus?: 'active' | 'standby' | 'exited';
		lastLogin: string | null;
		onboardingStatus: OnboardingStatus;
		onboardingPending?: string[];
		onboardingProgress: string;
		onboardingStartedAt: string | null;
		onboardingCompletedAt: string | null;
		xp: number | null;
		eco: number | null;
		level: number | null;
		avatarUrl: string | null;
		walletAddress: string | null;
		introWatchedAt: string | null;
		pendingLogin?: boolean;
		inviteSentAt?: string | null;
	}

	let members: Member[] = $state([]);
	let isLoading = $state(true);
	// Kept apart: a failed toggle must not replace the whole list with an error.
	let loadError = $state<string | null>(null);
	let actionError = $state<string | null>(null);

	const REQUIRED_STEP_COUNT = completionRequiredSubstepIds().length;

	let statusFilter = $state<StatusFilter>('all');
	let onboardingFilter = $state<OnboardingFilter>('All');
	let query = $state('');
	let sortKey = $state<SortKey>('name');
	let sortDir = $state<SortDir>('asc');

	const SORT_LABEL: Record<SortKey, string> = {
		name: 'Name',
		role: 'Role',
		onboarding: 'Onboarding',
		lastLogin: 'Last login',
		xp: 'XP'
	};

	/** Click a column: sort by it, or turn it around if it is already the sort. */
	function sortBy(key: SortKey) {
		if (sortKey === key) {
			sortDir = sortDir === 'asc' ? 'desc' : 'asc';
		} else {
			sortKey = key;
			sortDir = DEFAULT_DIR[key];
		}
	}

	function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
		if (sortKey !== key) return 'none';
		return sortDir === 'asc' ? 'ascending' : 'descending';
	}

	function statusOf(m: Member): Status {
		if (m.pendingLogin) return 'pending';
		if (m.membershipStatus === 'standby') return 'standby';
		if (m.membershipStatus === 'exited') return 'left';
		return 'active';
	}

	const statusCounts = $derived.by(() => {
		const counts: Record<StatusFilter, number> = {
			all: members.length,
			active: 0,
			standby: 0,
			pending: 0,
			left: 0
		};
		for (const m of members) counts[statusOf(m)]++;
		return counts;
	});

	const filteredMembers = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const matching = members.filter(
			(m) =>
				(statusFilter === 'all' || statusOf(m) === statusFilter) &&
				(onboardingFilter === 'All' || m.onboardingStatus === onboardingFilter) &&
				(!q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
		);
		return sortMembers(matching, sortKey, sortDir, REQUIRED_STEP_COUNT);
	});

	const filtersActive = $derived(
		statusFilter !== 'all' || onboardingFilter !== 'All' || query.trim() !== ''
	);

	function clearFilters() {
		statusFilter = 'all';
		onboardingFilter = 'All';
		query = '';
	}

	onMount(async () => {
		void loadManageableGroups();
		try {
			const res = await fetch('/api/admin/members');
			if (!res.ok) {
				if (res.status === 403) throw new Error('Only admins can see this list.');
				throw new Error('Could not load members.');
			}
			const data = await res.json();
			members = data.members;
		} catch (e) {
			console.error(e);
			loadError = e instanceof Error ? e.message : 'Unknown error';
		} finally {
			isLoading = false;
		}
	});

	function onboardingLabel(m: Member): string {
		switch (m.onboardingStatus) {
			case 'Complete':
				return 'Done';
			case 'In Progress': {
				const open = m.onboardingPending?.length;
				if (open === undefined || REQUIRED_STEP_COUNT === 0) return 'In progress';
				return `${REQUIRED_STEP_COUNT - open} of ${REQUIRED_STEP_COUNT} steps`;
			}
			default:
				return 'Not started';
		}
	}

	function formatDate(dateString: string | null | undefined) {
		if (!dateString) return 'Never';
		return new Date(dateString).toLocaleDateString([], {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	/** "Invited today", "Invited 3 days ago", "Invited May 23, 2026": month names keep their capital. */
	function invitedLabel(dateString: string | null | undefined): string {
		const rel = relativeDate(dateString);
		return /^[A-Z][a-z]+ \d/.test(rel) ? `Invited ${rel}` : `Invited ${rel.toLowerCase()}`;
	}

	/** "Today", "3 days ago", "5 weeks ago", then a plain date. */
	function relativeDate(dateString: string | null | undefined): string {
		if (!dateString) return 'Never';
		const then = new Date(dateString);
		const now = new Date();
		const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
		const startOfThen = new Date(then.getFullYear(), then.getMonth(), then.getDate());
		const days = Math.round((startOfToday.getTime() - startOfThen.getTime()) / 86_400_000);
		if (days <= 0) return 'Today';
		if (days === 1) return 'Yesterday';
		if (days < 14) return `${days} days ago`;
		if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
		return then.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function initials(name: string) {
		return name.slice(0, 2).toUpperCase();
	}

	let copiedWalletId = $state<string | null>(null);

	function shortWallet(address: string): string {
		return `${address.slice(0, 6)}...${address.slice(-4)}`;
	}

	async function copyWallet(address: string, memberId: string) {
		await navigator.clipboard.writeText(address);
		copiedWalletId = memberId;
		setTimeout(() => {
			if (copiedWalletId === memberId) copiedWalletId = null;
		}, 1500);
	}

	// Role and tool access (allowlisted Authentik groups)
	interface ManageableGroup {
		group: string;
		label: string;
		kind: 'role' | 'grant';
	}

	// Built from the server's allowlist rather than hardcoded, so the set of
	// toggles and the set the API will accept cannot drift apart.
	let manageableGroups = $state<ManageableGroup[]>([]);
	const roleGroups = $derived(manageableGroups.filter((g) => g.kind === 'role'));
	const toolGroups = $derived(manageableGroups.filter((g) => g.kind === 'grant'));
	// Keyed `${userId}:${group}` — several toggles can be in flight at once
	// without one member's click disabling another's.
	let groupBusy = $state<Record<string, boolean>>({});

	async function loadManageableGroups() {
		try {
			const res = await fetch('/api/admin/groups');
			if (res.ok) {
				const data = await res.json();
				manageableGroups = data.groups ?? [];
			}
		} catch {
			// Non-critical: the list still shows members without the toggles.
		}
	}

	function holdsGroup(member: Member, group: string): boolean {
		return member.groups.includes(group);
	}

	async function toggleGroup(member: Member, group: string) {
		const key = `${member.id}:${group}`;
		if (member.pendingLogin || groupBusy[key]) return;

		const action = holdsGroup(member, group) ? 'remove' : 'add';
		groupBusy = { ...groupBusy, [key]: true };
		actionError = null;
		try {
			const res = await fetch('/api/admin/groups', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ userId: member.id, group, action })
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.message || 'Could not update access.');
			member.groups = data.groups;
		} catch (e) {
			actionError = e instanceof Error ? e.message : 'Could not update access.';
		} finally {
			groupBusy = { ...groupBusy, [key]: false };
		}
	}

	// Drawer: one member's details. Held by id so it always reads the live row.
	let selectedId = $state<string | null>(null);
	const selected = $derived(members.find((m) => m.id === selectedId) ?? null);
	let closeButton = $state<HTMLButtonElement | null>(null);
	let returnFocus: HTMLElement | null = null;

	async function openMember(member: Member, e: MouseEvent) {
		returnFocus = e.currentTarget as HTMLElement;
		selectedId = member.id;
		actionError = null;
		await tick();
		closeButton?.focus({ preventScroll: true });
	}

	function closeMember() {
		selectedId = null;
		actionError = null;
		returnFocus?.focus({ preventScroll: true });
		returnFocus = null;
	}

	function onWindowKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && selectedId) closeMember();
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet avatar(member: Member, size: 'sm' | 'lg')}
	<span
		class="flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold
			{size === 'lg' ? 'h-13 w-13 text-sm' : 'h-9 w-9 text-[12.5px]'}
			{member.pendingLogin
			? 'border border-dashed border-stone-400 bg-stone-100 text-stone-600'
			: size === 'lg'
				? 'bg-ecohubs-dark text-white'
				: 'bg-emerald-50 text-ecohubs-dark'}"
		aria-hidden="true"
	>
		{#if member.avatarUrl}
			<img src={member.avatarUrl} alt="" class="h-full w-full object-cover" />
		{:else}
			{initials(member.name)}
		{/if}
	</span>
{/snippet}

{#snippet statusTag(member: Member)}
	{@const meta = STATUS_META[statusOf(member)]}
	<span class="tag {meta.tag}">{meta.label}</span>
{/snippet}

{#snippet points(member: Member)}
	<!-- Null is "never synced", not zero. Offcoin accounts start at 0, so a zero
	     here would state something about the member we never looked up. Each
	     figure is nullable on its own: a member linked before the ECO column
	     existed has a level and no balance. -->
	{#if member.pendingLogin}
		<span class="text-stone-400">--</span>
	{:else}
		<span title={member.xp === null ? 'No XP synced yet' : 'XP'}
			>{member.xp === null ? '--' : member.xp.toLocaleString()}</span
		>
		<span class="text-stone-400">/</span>
		<span title={member.eco === null ? 'No ECO balance synced yet' : 'ECO balance'}
			>{member.eco === null ? '--' : member.eco.toLocaleString()}</span
		>
	{/if}
{/snippet}

{#if isLoading}
	<div class="flex items-center gap-2 py-10 text-stone-600">
		<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin" />
		Loading members...
	</div>
{:else if loadError}
	<div
		class="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
		role="alert"
	>
		<Icon icon="tabler:alert-triangle" class="h-5 w-5 shrink-0" />
		{loadError}
	</div>
{:else}
	<div in:fade={{ duration: 150 }}>
		<!-- Search and onboarding filter -->
		<div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
			<label class="flex flex-col gap-1.5 text-[13px] font-medium text-stone-700 sm:w-72">
				Search
				<span class="relative">
					<Icon
						icon="tabler:search"
						class="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400"
					/>
					<input
						type="search"
						bind:value={query}
						placeholder="Name or email"
						class="field rounded-full pl-10"
					/>
				</span>
			</label>
			<label class="flex flex-col gap-1.5 text-[13px] font-medium text-stone-700 sm:w-56">
				Onboarding
				<select bind:value={onboardingFilter} class="field rounded-full">
					{#each ONBOARDING_FILTERS as f (f.id)}
						<option value={f.id}>{f.label}</option>
					{/each}
				</select>
			</label>
		</div>

		<!-- Status filter pills -->
		<div role="group" aria-label="Filter by status" class="mt-5 mb-4 flex flex-wrap gap-1.5">
			{#each STATUS_FILTERS as f (f.id)}
				{@const on = statusFilter === f.id}
				<button
					type="button"
					aria-pressed={on}
					onclick={() => (statusFilter = f.id)}
					class="inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors
						{on
						? 'border-ecohubs-dark bg-ecohubs-dark text-white'
						: 'border-stone-300 bg-white text-stone-800 hover:border-ecohubs-dark'}"
				>
					{f.label}
					<span class="font-mono text-[11.5px] {on ? 'text-emerald-100' : 'text-stone-500'}"
						>{statusCounts[f.id]}</span
					>
				</button>
			{/each}
		</div>

		{#if actionError && !selected}
			<p
				class="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
				role="alert"
			>
				<Icon icon="tabler:alert-triangle" class="h-4 w-4 shrink-0" />
				{actionError}
			</p>
		{/if}

		{#if filteredMembers.length === 0}
			<div class="card px-6 py-10 text-center">
				<p class="text-stone-600">No one matches these filters.</p>
				{#if filtersActive}
					<button type="button" class="btn-secondary mt-4" onclick={clearFilters}>
						Clear filters
					</button>
				{/if}
			</div>
		{:else}
			{#snippet sortHeader(key: SortKey, label: string, pad: string)}
				{@const on = sortKey === key}
				<th class="{pad} py-2 font-medium whitespace-nowrap" aria-sort={ariaSort(key)}>
					<button
						type="button"
						onclick={() => sortBy(key)}
						class="-mx-1.5 inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 uppercase hover:text-ecohubs-dark {on
							? 'text-ecohubs-dark'
							: ''}"
					>
						{label}
						<Icon
							icon={on
								? sortDir === 'asc'
									? 'tabler:arrow-up'
									: 'tabler:arrow-down'
								: 'tabler:arrows-sort'}
							class="h-3.5 w-3.5 {on ? '' : 'text-stone-400'}"
						/>
					</button>
				</th>
			{/snippet}

			<!-- Phones: choose the order from a menu, since there are no columns -->
			<div class="mb-3 flex items-center gap-2 md:hidden">
				<label for="member-sort" class="text-[13px] font-medium text-stone-700">Sort by</label>
				<select
					id="member-sort"
					class="field w-auto rounded-full py-2"
					value={sortKey}
					onchange={(e) => {
						sortKey = e.currentTarget.value as SortKey;
						sortDir = DEFAULT_DIR[sortKey];
					}}
				>
					{#each Object.entries(SORT_LABEL) as [key, label] (key)}
						<option value={key}>{label}</option>
					{/each}
				</select>
				<button
					type="button"
					class="flex h-10 w-10 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-700 hover:border-ecohubs-dark"
					onclick={() => (sortDir = sortDir === 'asc' ? 'desc' : 'asc')}
					aria-label={sortDir === 'asc'
						? 'Ascending, tap to reverse'
						: 'Descending, tap to reverse'}
				>
					<Icon
						icon={sortDir === 'asc' ? 'tabler:arrow-up' : 'tabler:arrow-down'}
						class="h-4 w-4"
					/>
				</button>
			</div>

			<!-- Wide screens: a table -->
			<div class="card hidden overflow-x-auto md:block">
				<table class="w-full min-w-[860px] border-collapse text-left text-sm">
					<thead>
						<tr
							class="border-b border-stone-200 bg-stone-50 font-mono text-[12px] tracking-wider text-stone-600 uppercase"
						>
							{@render sortHeader('name', 'Member', 'px-5')}
							{@render sortHeader('role', 'Role', 'px-3')}
							<th class="px-3 py-3 font-medium">Tool access</th>
							{@render sortHeader('onboarding', 'Onboarding', 'px-3')}
							{@render sortHeader('lastLogin', 'Last login', 'px-3')}
							{@render sortHeader('xp', 'XP / ECO', 'px-5')}
						</tr>
					</thead>
					<tbody class="divide-y divide-stone-100">
						{#each filteredMembers as member (member.id)}
							{@const role = resolveRole(member.groups)}
							<tr
								class="transition-colors {selectedId === member.id
									? 'bg-ecohubs-ivory'
									: 'hover:bg-stone-50'}"
							>
								<td class="px-5 py-3">
									<button
										type="button"
										onclick={(e) => openMember(member, e)}
										class="flex items-center gap-3 rounded-lg text-left"
										aria-label="Show details for {member.name}"
									>
										{@render avatar(member, 'sm')}
										<span class="flex min-w-0 flex-col gap-0.5">
											<span class="flex flex-wrap items-center gap-2">
												<span
													class="text-[14.5px] font-semibold text-ecohubs-text underline decoration-stone-300 underline-offset-[3px] hover:decoration-ecohubs-dark"
													>{member.name}</span
												>
												{@render statusTag(member)}
											</span>
											<span class="truncate text-[13px] text-stone-600">{member.email}</span>
										</span>
									</button>
								</td>
								<td class="px-3 py-3 font-medium text-stone-800">
									{member.pendingLogin ? '—' : ROLE_LABEL[role]}
								</td>
								<td class="px-3 py-3">
									{#if member.pendingLogin}
										<span class="text-stone-400">—</span>
									{:else}
										<span class="flex gap-1">
											{#each toolGroups as g (g.group)}
												{@const held = holdsGroup(member, g.group)}
												<span
													class="rounded-full px-2 py-0.5 text-[12px] whitespace-nowrap {held
														? 'border border-ecohubs-dark bg-ecohubs-dark text-white'
														: 'border border-stone-200 text-stone-500'}"
												>
													{g.label}<span class="sr-only">{held ? ': yes' : ': no'}</span>
												</span>
											{/each}
										</span>
									{/if}
								</td>
								<td class="px-3 py-3 text-stone-700">{onboardingLabel(member)}</td>
								<td class="px-3 py-3 whitespace-nowrap text-stone-700">
									{#if member.pendingLogin}
										<span title={formatDate(member.inviteSentAt)}
											>{invitedLabel(member.inviteSentAt)}</span
										>
									{:else}
										<span title={formatDate(member.lastLogin)}
											>{relativeDate(member.lastLogin)}</span
										>
									{/if}
								</td>
								<td class="px-5 py-3 font-mono text-[12.5px] whitespace-nowrap text-stone-700">
									{@render points(member)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<!-- Phones: a list of cards -->
			<ul class="space-y-3 md:hidden">
				{#each filteredMembers as member (member.id)}
					{@const role = resolveRole(member.groups)}
					<li>
						<button
							type="button"
							onclick={(e) => openMember(member, e)}
							class="card flex w-full flex-col gap-3 p-4 text-left transition-colors hover:border-ecohubs-primary/50
								{selectedId === member.id ? 'bg-ecohubs-ivory' : ''}"
						>
							<span class="flex items-center gap-3">
								{@render avatar(member, 'sm')}
								<span class="flex min-w-0 flex-1 flex-col gap-0.5">
									<span class="truncate text-[15px] font-semibold text-ecohubs-text"
										>{member.name}</span
									>
									<span class="truncate text-[13px] text-stone-600">{member.email}</span>
								</span>
								{@render statusTag(member)}
							</span>
							<span class="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
								<span class="text-stone-500">Role</span>
								<span class="text-stone-800">{member.pendingLogin ? '—' : ROLE_LABEL[role]}</span>
								<span class="text-stone-500">Onboarding</span>
								<span class="text-stone-800">{onboardingLabel(member)}</span>
								<span class="text-stone-500">{member.pendingLogin ? 'Invited' : 'Last login'}</span>
								<span class="text-stone-800"
									>{relativeDate(
										member.pendingLogin ? member.inviteSentAt : member.lastLogin
									)}</span
								>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<!-- Member drawer -->
{#if selected}
	{@const member = selected}
	{@const role = resolveRole(member.groups)}
	<!-- On narrow screens the drawer covers the page, so it gets a backdrop. -->
	<button
		type="button"
		class="fixed inset-0 z-40 bg-stone-900/30 lg:hidden"
		aria-label="Close details"
		tabindex="-1"
		onclick={closeMember}
		transition:fade={{ duration: 150 }}
	></button>
	<aside
		aria-label="Details for {member.name}"
		class="fixed inset-y-0 right-0 z-50 w-full max-w-[420px] overflow-y-auto border-l border-stone-200 bg-white p-6 shadow-[-24px_0_48px_-32px_rgba(28,25,23,0.35)] sm:p-7 lg:top-16 lg:z-30"
		transition:fly={{ x: 40, duration: 200 }}
	>
		<div class="flex items-start justify-between gap-3">
			<div class="flex min-w-0 items-center gap-3.5">
				{@render avatar(member, 'lg')}
				<div class="min-w-0">
					<h2 class="font-serif text-[22px] leading-tight font-medium text-ecohubs-text">
						{member.name}
					</h2>
					<p class="mt-0.5 truncate text-[13.5px] text-stone-600">{member.email}</p>
				</div>
			</div>
			<button
				type="button"
				bind:this={closeButton}
				onclick={closeMember}
				aria-label="Close details"
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-700 transition-colors hover:border-ecohubs-dark"
			>
				<Icon icon="tabler:x" class="h-4.5 w-4.5" />
			</button>
		</div>

		{#if actionError}
			<p
				class="mt-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
				role="alert"
			>
				<Icon icon="tabler:alert-triangle" class="h-4 w-4 shrink-0" />
				{actionError}
			</p>
		{/if}

		{#if member.pendingLogin}
			<p class="mt-6 rounded-xl bg-stone-50 px-4 py-3 text-sm leading-relaxed text-stone-700">
				Accepted, and the invite went out {formatDate(member.inviteSentAt)}. They haven't logged in
				yet, so there is no role or access to change until they do.
			</p>
		{:else}
			<!-- Role -->
			<h3 class="mt-6 text-[13.5px] font-semibold text-ecohubs-text">Role</h3>
			<p class="mt-1.5 text-[15px] text-stone-800">{ROLE_LABEL[role]}</p>
			{#each roleGroups as g (g.group)}
				{@const held = holdsGroup(member, g.group)}
				{@const busy = groupBusy[`${member.id}:${g.group}`]}
				<button
					type="button"
					class="btn-secondary mt-3"
					aria-pressed={held}
					disabled={busy}
					onclick={() => toggleGroup(member, g.group)}
				>
					{#if busy}<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />{/if}
					{held ? `Remove ${g.label.toLowerCase()} role` : `Make ${g.label.toLowerCase()}`}
				</button>
			{/each}
			<p class="mt-2 text-[13px] leading-relaxed text-stone-600">
				Steward is the only role you can change here, and each change goes on the membership log
				with your name. Member comes with the Offcoin level, and admin is granted in Authentik.
			</p>

			<!-- Tool access -->
			{#if toolGroups.length > 0}
				<h3 class="mt-6 text-[13.5px] font-semibold text-ecohubs-text">Tool access</h3>
				<div class="mt-2 flex flex-wrap gap-1.5">
					{#each toolGroups as g (g.group)}
						{@const held = holdsGroup(member, g.group)}
						{@const busy = groupBusy[`${member.id}:${g.group}`]}
						<button
							type="button"
							aria-pressed={held}
							disabled={busy}
							onclick={() => toggleGroup(member, g.group)}
							title={held ? `Remove ${g.label} access` : `Grant ${g.label} access`}
							class="inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm transition-colors disabled:opacity-60
								{held
								? 'border-ecohubs-dark bg-ecohubs-dark text-white hover:border-ecohubs-deep hover:bg-ecohubs-deep'
								: 'border-stone-300 bg-white text-stone-700 hover:border-ecohubs-dark'}"
						>
							{#if busy}
								<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
							{:else if held}
								<Icon icon="tabler:check" class="h-4 w-4" />
							{/if}
							{g.label}
						</button>
					{/each}
				</div>
				<p class="mt-2 text-[13px] text-stone-600">Select a tool to grant or remove it.</p>
			{/if}
		{/if}

		<!-- Onboarding -->
		<h3 class="mt-6 mb-2.5 text-[13.5px] font-semibold text-ecohubs-text">Onboarding</h3>
		{#if member.pendingLogin}
			<p class="text-sm text-stone-600">Starts when they first log in.</p>
		{:else}
			<OnboardingDetails
				onboardingProgress={member.onboardingProgress}
				introWatchedAt={member.introWatchedAt}
			/>
		{/if}
		<a href="/org/onboarding" class="link mt-3 inline-block text-sm">Open the onboarding board</a>

		<!-- Membership -->
		<h3 class="mt-6 mb-2 text-[13.5px] font-semibold text-ecohubs-text">Membership</h3>
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
			<dt class="text-stone-600">Status</dt>
			<dd>{STATUS_META[statusOf(member)].label}</dd>
			{#if member.pendingLogin}
				<dt class="text-stone-600">Invite sent</dt>
				<dd>{formatDate(member.inviteSentAt)}</dd>
			{:else}
				<dt class="text-stone-600">Last login</dt>
				<dd>{formatDate(member.lastLogin)}</dd>
				{#if member.onboardingStartedAt}
					<dt class="text-stone-600">Onboarding started</dt>
					<dd>{formatDate(member.onboardingStartedAt)}</dd>
				{/if}
				{#if member.onboardingCompletedAt}
					<dt class="text-stone-600">Onboarding finished</dt>
					<dd>{formatDate(member.onboardingCompletedAt)}</dd>
				{/if}
				<dt class="text-stone-600">Offcoin level</dt>
				<dd>
					{#if member.level === null}
						<span class="text-stone-500">Not synced yet</span>
					{:else}
						<span class="font-mono">L{member.level}</span>
					{/if}
				</dd>
				<dt class="text-stone-600">XP / ECO</dt>
				<dd class="font-mono text-[13px]">{@render points(member)}</dd>
				<dt class="text-stone-600">Wallet</dt>
				<dd>
					{#if member.walletAddress}
						<span class="inline-flex items-center gap-1">
							<span class="font-mono text-[13px]">{shortWallet(member.walletAddress)}</span>
							<button
								type="button"
								class="flex h-8 w-8 items-center justify-center rounded-full text-stone-600 transition-colors hover:bg-ecohubs-ivory hover:text-ecohubs-dark"
								onclick={() => copyWallet(member.walletAddress!, member.id)}
								aria-label="Copy full wallet address"
								title="Copy full address"
							>
								{#if copiedWalletId === member.id}
									<Icon icon="tabler:check" class="h-4 w-4 text-ecohubs-primary" />
								{:else}
									<Icon icon="tabler:copy" class="h-4 w-4" />
								{/if}
							</button>
						</span>
					{:else}
						<span class="text-stone-500">None linked</span>
					{/if}
				</dd>
			{/if}
		</dl>
	</aside>
{/if}
