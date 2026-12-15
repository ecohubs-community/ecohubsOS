<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '@iconify/svelte';
	import { badges } from '$lib/badges.svelte';
	import { auth } from '$lib/auth.svelte';

	interface Recipient {
		id: string;
		name: string;
		role: string;
		level: number;
	}
	interface GrantRow {
		id: string;
		recipientName: string;
		actorName: string;
		eco: number;
		xp: number;
		reason: string;
		announced: boolean;
		createdAt: string | null;
	}

	let recipients = $state<Recipient[]>([]);
	let recent = $state<GrantRow[]>([]);
	let limits = $state({ maxEcoPerGrant: 66, ecoToXpRatio: 1.5, xpRemainingToday: 500 });

	let loading = $state(true);
	let selectedIds = $state<string[]>([]);
	let search = $state('');
	let listOpen = $state(false);
	let activeIndex = $state(0);
	let eco = $state(10);
	let reason = $state('');
	let submitting = $state(false);
	let error = $state<string | null>(null);
	let success = $state<string | null>(null);

	// One number, two currencies. The steward picks the ECO; the XP follows at
	// the same ratio Puckstack uses, so the same contribution is worth the same
	// wherever it is recognised — and nobody has to reason about two sliders.
	const xp = $derived(Math.max(0, Math.round(eco * limits.ecoToXpRatio)));
	const selected = $derived(
		selectedIds.map((id) => recipients.find((r) => r.id === id)).filter((r): r is Recipient => !!r)
	);
	// The daily limit counts every grant, so several people share it.
	const totalXp = $derived(xp * Math.max(1, selected.length));
	const overDailyLimit = $derived(totalXp > limits.xpRemainingToday);

	// Members you can still add: not yourself, not already picked, matching the search.
	const matches = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return recipients.filter(
			(r) =>
				r.id !== auth.user?.id &&
				!selectedIds.includes(r.id) &&
				(!q || r.name.toLowerCase().includes(q))
		);
	});

	function add(r: Recipient) {
		selectedIds = [...selectedIds, r.id];
		search = '';
		activeIndex = 0;
	}

	function remove(id: string) {
		selectedIds = selectedIds.filter((x) => x !== id);
	}

	function onSearchKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			listOpen = true;
			activeIndex = Math.min(activeIndex + 1, matches.length - 1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const pick = matches[activeIndex];
			if (listOpen && pick) add(pick);
		} else if (e.key === 'Escape') {
			listOpen = false;
		} else if (e.key === 'Backspace' && search === '' && selectedIds.length > 0) {
			selectedIds = selectedIds.slice(0, -1);
		}
	}

	async function load() {
		loading = true;
		try {
			const res = await fetch('/api/rewards');
			if (res.ok) {
				const data = await res.json();
				recipients = data.recipients ?? [];
				recent = data.recent ?? [];
				limits = data.limits ?? limits;
				if (eco > limits.maxEcoPerGrant) eco = limits.maxEcoPerGrant;
			}
		} finally {
			loading = false;
		}
	}

	/**
	 * One grant per person, one after another. The server checks the daily
	 * limit on every grant, so sending them in turn keeps that check honest.
	 * Anyone whose grant fails stays selected, with the reason, so it can be
	 * fixed and sent again without re-granting the others.
	 */
	async function submit() {
		error = null;
		success = null;
		submitting = true;
		const sent: string[] = [];
		const levelled: string[] = [];
		const unannounced: string[] = [];
		const failed: { id: string; name: string; message: string }[] = [];
		for (const r of selected) {
			try {
				const res = await fetch('/api/rewards', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ recipientUserId: r.id, eco, reason })
				});
				const data = await res.json().catch(() => ({}));
				if (!res.ok) throw new Error(data.message ?? 'Could not grant');
				sent.push(r.name);
				if (data.announced === false) unannounced.push(r.name);
				if (data.levelledUp) levelled.push(`${r.name} reached Level ${data.newLevel}`);
			} catch (e) {
				failed.push({
					id: r.id,
					name: r.name,
					message: e instanceof Error ? e.message : 'Could not grant'
				});
			}
		}

		if (sent.length > 0) {
			success =
				`Sent to ${sent.join(', ')}` +
				(unannounced.length === 0
					? ', and posted to Discord.'
					: `. The Discord post did not go out for ${unannounced.join(', ')}; the grant itself stands.`) +
				(levelled.length > 0 ? ` ${levelled.join('; ')}.` : '');
		}
		if (failed.length > 0) {
			error = failed.map((f) => `${f.name}: ${f.message}`).join(' · ');
			selectedIds = failed.map((f) => f.id);
		} else {
			selectedIds = [];
			reason = '';
		}
		if (sent.length > 0) {
			await load();
			badges.refresh();
		}
		submitting = false;
	}

	onMount(load);
</script>

<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
	<section class="card p-5 sm:p-6" aria-labelledby="grant-heading">
		<h2 id="grant-heading" class="font-serif text-xl font-medium text-ecohubs-text">New grant</h2>
		<p class="mt-1 text-sm text-stone-600">
			Every grant is posted to Discord with who it went to, what it was for, and how much.
		</p>

		{#if loading}
			<div class="flex items-center gap-2 py-10 text-stone-600">
				<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin" />
				Loading members...
			</div>
		{:else}
			<div class="mt-5 space-y-5">
				<!-- Who: pick one or more members -->
				<div class="relative">
					<label for="who-search" class="mb-1.5 block text-[13.5px] font-medium text-stone-800">
						Who
						<span class="font-normal text-stone-500">(pick one or more)</span>
					</label>
					<div
						class="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-2 py-1.5 focus-within:border-ecohubs-dark"
					>
						{#each selected as r (r.id)}
							<span
								class="inline-flex items-center gap-1 rounded-full bg-ecohubs-dark py-1 pr-1 pl-3 text-[13px] text-white"
							>
								{r.name}
								<button
									type="button"
									onclick={() => remove(r.id)}
									class="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/20"
									aria-label="Remove {r.name}"
								>
									<Icon icon="tabler:x" class="h-3.5 w-3.5" />
								</button>
							</span>
						{/each}
						<input
							id="who-search"
							type="text"
							role="combobox"
							aria-expanded={listOpen && matches.length > 0}
							aria-controls="who-options"
							aria-autocomplete="list"
							aria-activedescendant={listOpen && matches[activeIndex]
								? `who-${matches[activeIndex].id}`
								: undefined}
							autocomplete="off"
							bind:value={search}
							oninput={() => {
								listOpen = true;
								activeIndex = 0;
							}}
							onfocus={() => (listOpen = true)}
							onblur={() => setTimeout(() => (listOpen = false), 120)}
							onkeydown={onSearchKey}
							placeholder={selected.length === 0 ? 'Search members…' : 'Add another…'}
							class="min-w-32 flex-1 border-0 bg-transparent px-1.5 py-1 text-[15px] focus:ring-0"
						/>
					</div>
					{#if listOpen && matches.length > 0}
						<ul
							id="who-options"
							role="listbox"
							aria-label="Members"
							class="absolute z-20 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border border-stone-200 bg-white py-1 shadow-[0_18px_40px_-18px_rgba(28,25,23,0.25)]"
						>
							{#each matches as r, i (r.id)}
								<li
									id="who-{r.id}"
									role="option"
									aria-selected={i === activeIndex}
									class="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-[14.5px] {i ===
									activeIndex
										? 'bg-ecohubs-ivory'
										: 'hover:bg-stone-50'}"
									onmousedown={(e) => {
										e.preventDefault();
										add(r);
									}}
									onmouseenter={() => (activeIndex = i)}
								>
									<span class="font-medium text-ecohubs-text">{r.name}</span>
									<span class="text-[13px] text-stone-500">{r.role}, Level {r.level}</span>
								</li>
							{/each}
						</ul>
					{:else if listOpen && search.trim() && matches.length === 0}
						<p
							class="absolute z-20 mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-[14px] text-stone-600"
						>
							Nobody else matches "{search.trim()}".
						</p>
					{/if}
					{#if recipients.length === 0}
						<p class="mt-1.5 text-[13px] text-amber-900">There is nobody else to grant to yet.</p>
					{/if}
				</div>

				<!-- How much: one slider, both currencies -->
				<div>
					<div class="mb-1.5 flex items-baseline justify-between gap-3">
						<span class="text-[13.5px] font-medium text-stone-800">How much</span>
						<span class="font-mono text-[12px] text-stone-500">
							{limits.xpRemainingToday} XP left today
						</span>
					</div>
					<div class="rounded-2xl border border-stone-200 bg-ecohubs-ivory/60 p-4">
						<div class="mb-3 flex items-center justify-center gap-6">
							<div class="text-center">
								<div class="font-mono text-2xl font-medium text-ecohubs-accent">{eco}</div>
								<div class="kicker">ECO</div>
							</div>
							<Icon icon="tabler:plus" class="h-4 w-4 text-stone-400" />
							<div class="text-center">
								<div class="font-mono text-2xl font-medium text-ecohubs-primary">{xp}</div>
								<div class="kicker">XP</div>
							</div>
						</div>
						<input
							type="range"
							min="1"
							max={limits.maxEcoPerGrant}
							bind:value={eco}
							aria-label="ECO to grant"
							class="h-10 w-full accent-ecohubs-dark"
						/>
						<div class="flex justify-between font-mono text-[11px] text-stone-500">
							<span>1</span>
							<span>max {limits.maxEcoPerGrant}</span>
						</div>
						<p class="mt-2 text-center text-[12px] text-stone-600">
							XP follows ECO at {limits.ecoToXpRatio}×, the same rate as Puckstack tasks.
						</p>
					</div>
					{#if selected.length > 1}
						<p class="mt-1.5 text-[13px] text-stone-600">
							Each of the {selected.length} gets {eco} ECO and {xp} XP: {totalXp} XP in all.
						</p>
					{/if}
					{#if overDailyLimit}
						<p class="mt-1.5 text-[13px] text-amber-900">
							That is more XP than you have left today.
						</p>
					{/if}
				</div>

				<!-- What for -->
				<label class="block">
					<span class="mb-1.5 block text-[13.5px] font-medium text-stone-800">
						What for
						<span class="font-normal text-stone-500">(this appears in the Discord post)</span>
					</span>
					<input
						bind:value={reason}
						placeholder="e.g. ran the Tuesday call and wrote up the notes"
						maxlength="200"
						class="field"
					/>
				</label>

				{#if error}
					<p
						class="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
						role="alert"
					>
						{error}
					</p>
				{/if}
				{#if success}
					<p
						class="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-ecohubs-dark"
						role="status"
					>
						{success}
					</p>
				{/if}

				<button
					type="button"
					onclick={submit}
					disabled={submitting ||
						selected.length === 0 ||
						reason.trim().length < 5 ||
						overDailyLimit}
					class="btn-primary w-full sm:w-auto"
				>
					{#if submitting}
						<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
					{:else}
						<Icon icon="tabler:gift" class="h-4 w-4" />
					{/if}
					{selected.length === 1
						? `Grant to ${selected[0].name}`
						: selected.length > 1
							? `Grant to ${selected.length} members`
							: 'Grant'}
				</button>
			</div>
		{/if}
	</section>

	<!-- Recent -->
	<section aria-labelledby="recent-heading">
		<h2 id="recent-heading" class="kicker mb-3">Recently granted</h2>
		{#if loading}
			<p class="text-sm text-stone-500">Loading...</p>
		{:else if recent.length === 0}
			<p class="text-sm text-stone-600">No grants yet.</p>
		{:else}
			<ul class="card max-h-[32rem] divide-y divide-stone-100 overflow-y-auto">
				{#each recent as g (g.id)}
					<li class="px-4 py-3 text-sm">
						<div class="flex items-baseline justify-between gap-3">
							<span class="min-w-0 text-stone-700">
								{g.actorName} → <span class="font-medium text-ecohubs-text">{g.recipientName}</span>
							</span>
							<span class="shrink-0 font-mono text-[12px] text-stone-500">
								{g.eco} ECO / {g.xp} XP
							</span>
						</div>
						<p class="mt-0.5 text-[13px] text-stone-600">{g.reason}</p>
						{#if !g.announced}
							<p class="mt-1">
								<span class="tag bg-amber-100 text-amber-900">Not posted to Discord</span>
							</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>
