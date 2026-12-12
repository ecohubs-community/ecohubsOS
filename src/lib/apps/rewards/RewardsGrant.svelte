<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '@iconify/svelte';
	import { badges } from '$lib/badges.svelte';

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
	let recipientId = $state('');
	let eco = $state(10);
	let reason = $state('');
	let submitting = $state(false);
	let error = $state<string | null>(null);
	let success = $state<string | null>(null);

	// One number, two currencies. The steward picks the ECO; the XP follows at
	// the same ratio Puckstack uses, so the same contribution is worth the same
	// wherever it is recognised — and nobody has to reason about two sliders.
	const xp = $derived(Math.max(0, Math.round(eco * limits.ecoToXpRatio)));
	const overDailyLimit = $derived(xp > limits.xpRemainingToday);
	const recipient = $derived(recipients.find((r) => r.id === recipientId) ?? null);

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

	async function submit() {
		error = null;
		success = null;
		submitting = true;
		try {
			const res = await fetch('/api/rewards', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ recipientUserId: recipientId, eco, reason })
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.message ?? 'Could not grant');

			success = data.levelledUp
				? `Sent — and that took them to Level ${data.newLevel}.`
				: 'Sent, and posted to Discord.';
			reason = '';
			recipientId = '';
			await load();
			badges.refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not grant';
		} finally {
			submitting = false;
		}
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
				<!-- Who -->
				<label class="block">
					<span class="mb-1.5 block text-[13.5px] font-medium text-stone-800">Who</span>
					<select bind:value={recipientId} class="field">
						<option value="">Choose a member…</option>
						{#each recipients as r (r.id)}
							<option value={r.id}>{r.name} — {r.role}, Level {r.level}</option>
						{/each}
					</select>
					{#if recipients.length === 0}
						<p class="mt-1.5 text-[13px] text-amber-900">
							Nobody has connected Offcoin yet, so there is nobody to grant to.
						</p>
					{/if}
				</label>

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
					disabled={submitting || !recipientId || reason.trim().length < 5 || overDailyLimit}
					class="btn-primary w-full sm:w-auto"
				>
					{#if submitting}
						<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
					{:else}
						<Icon icon="tabler:gift" class="h-4 w-4" />
					{/if}
					{recipient ? `Grant to ${recipient.name}` : 'Grant'}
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
			<ul class="card divide-y divide-stone-100">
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
