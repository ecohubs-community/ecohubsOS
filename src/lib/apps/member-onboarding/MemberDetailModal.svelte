<script lang="ts">
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { portal } from '$lib/actions/portal';
	import { auth } from '$lib/auth.svelte';
	import {
		type OnboardingDetail,
		STAGE_META,
		agoPhrase,
		alreadyDoneMessage,
		boardColumn,
		fmtDate,
		standbyFollowUpDue
	} from './types';
	import NotesList from './NotesList.svelte';
	import EmailComposerModal from './EmailComposerModal.svelte';

	// A right-side drawer for one member. Rendered only while active (the parent
	// guards with {#if}/{#key}), so the detail is loaded on mount rather than via
	// an $effect on `open`.
	let {
		onboardingId,
		onClose,
		onUpdated
	}: {
		onboardingId: string;
		onClose: () => void;
		onUpdated: () => void;
	} = $props();

	let detail = $state<OnboardingDetail | null>(null);
	let error = $state<string | null>(null);

	let composerOpen = $state(false);
	let composerKind = $state<'reminder' | 'buddyCall'>('reminder');

	let showLogForm = $state(false);
	let logDate = $state('');
	let logWith = $state('');

	// Usually the person logging the call is the one who held it, so start
	// with their name. They can change it if a different steward did.
	function openLogForm() {
		if (!logWith.trim()) {
			logWith = auth.user?.displayName?.trim() || auth.user?.name?.trim() || '';
		}
		showLogForm = true;
	}
	let logBusy = $state(false);
	let skipBusy = $state(false);
	let dormantBusy = $state(false);
	let standbyBusy = $state(false);
	let markBusy = $state(false);
	let showStandbyForm = $state(false);
	let standbyUntil = $state('');

	let closeButton = $state<HTMLButtonElement | null>(null);

	onMount(() => {
		load();
		closeButton?.focus();
	});

	async function load() {
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}`);
			if (!res.ok) throw new Error('Could not load this member');
			detail = await res.json();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not load this member';
		}
	}

	// Refresh detail + parent board after any mutation.
	function refresh() {
		load();
		onUpdated();
	}

	function openComposer(kind: 'reminder' | 'buddyCall') {
		error = null;
		composerKind = kind;
		composerOpen = true;
	}

	function onComposerDone() {
		composerOpen = false;
		refresh();
	}

	/**
	 * "Mark as reminded" without opening the composer. Sends the value this
	 * drawer last saw, so if another steward got there first the server says so
	 * (409) instead of recording it twice.
	 */
	async function markReminded() {
		if (markBusy || !detail) return;
		markBusy = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/reminder`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ mode: 'mark', expectedReminderSentAt: detail.reminderSentAt })
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				if (res.status === 409) {
					error = alreadyDoneMessage(data);
					refresh();
				} else {
					error = data.message || 'Could not record the reminder';
				}
				return;
			}
			refresh();
		} catch {
			error = 'Could not record the reminder';
		} finally {
			markBusy = false;
		}
	}

	async function logBuddyCall() {
		if (logBusy) return;
		logBusy = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/buddy-call/log`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ date: logDate || new Date().toISOString(), withWhom: logWith })
			});
			if (!res.ok) throw new Error('Could not log the call');
			showLogForm = false;
			logWith = '';
			logDate = '';
			refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not log the call';
		} finally {
			logBusy = false;
		}
	}

	async function toggleSkip(skip: boolean) {
		if (skipBusy) return;
		skipBusy = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/buddy-call/skip`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ skip })
			});
			if (!res.ok) throw new Error('Could not update the buddy call');
			refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not update the buddy call';
		} finally {
			skipBusy = false;
		}
	}

	async function toggleDormant(dormant: boolean) {
		if (dormantBusy) return;
		dormantBusy = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/dormant`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ dormant })
			});
			if (!res.ok) throw new Error('Could not update the status');
			refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not update the status';
		} finally {
			dormantBusy = false;
		}
	}

	async function toggleStandby(standby: boolean) {
		if (standbyBusy) return;
		standbyBusy = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/standby`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ standby, until: standby ? standbyUntil || null : null })
			});
			if (!res.ok) throw new Error('Could not update the status');
			showStandbyForm = false;
			standbyUntil = '';
			refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not update the status';
		} finally {
			standbyBusy = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		// The composer sits on top and closes itself first.
		if (e.key === 'Escape' && !composerOpen) onClose();
	}

	const by = (name: string | null) => (name ? ` by ${name}` : '');

	/** What the steward should do next. Drives the ivory panel at the top. */
	type Next =
		| 'dormant'
		| 'standby'
		| 'complete'
		| 'remind'
		| 'wait_accepted'
		| 'wait_reminded'
		| 'invite'
		| 'log'
		| 'wait_onboarding';

	const next = $derived.by<Next | null>(() => {
		const d = detail;
		if (!d) return null;
		if (d.stage === 'dormant') return 'dormant';
		if (d.stage === 'standby') return 'standby';
		if (d.stage === 'complete') return 'complete';
		if (d.stage === 'reminder' && !d.reminderSentAt) return 'remind';
		if (d.stage === 'accepted') return 'wait_accepted';
		if (d.stage === 'reminder') return 'wait_reminded';
		if (d.stage === 'logged_in') return 'invite';
		if (!d.buddyCallAt && !d.buddyCallSkippedAt) return 'log';
		return 'wait_onboarding';
	});

	const eventIcon: Record<string, string> = {
		accepted: 'tabler:user-plus',
		reminder_sent: 'tabler:mail-forward',
		logged_in: 'tabler:login',
		buddy_call_invited: 'tabler:calendar-plus',
		buddy_call_held: 'tabler:phone-check',
		buddy_call_skipped: 'tabler:calendar-off',
		buddy_call_unskipped: 'tabler:calendar-plus',
		set_dormant: 'tabler:user-off',
		reactivated: 'tabler:user-check',
		set_standby: 'tabler:player-pause',
		resumed: 'tabler:player-play',
		note_added: 'tabler:note',
		note_edited: 'tabler:pencil',
		note_deleted: 'tabler:trash',
		completed: 'tabler:circle-check'
	};

	const quiet =
		'inline-flex min-h-10 items-center gap-1.5 text-[13.5px] text-stone-700 underline decoration-stone-300 underline-offset-4 hover:text-ecohubs-dark hover:decoration-ecohubs-dark disabled:opacity-50';
</script>

<svelte:window onkeydown={handleKeydown} />

<div use:portal class="fixed inset-0 z-[9999]">
	<button
		type="button"
		class="absolute inset-0 h-full w-full cursor-default bg-stone-900/30"
		aria-label="Close details"
		tabindex="-1"
		onclick={onClose}
	></button>

	<div
		class="absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col overflow-y-auto border-l border-stone-200 bg-white text-ecohubs-text"
		role="dialog"
		aria-modal="true"
		aria-label="Onboarding details"
	>
		<div class="p-6 sm:p-7">
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0">
					{#if detail}
						{@const col = STAGE_META[boardColumn(detail)]}
						<p class="font-mono text-[10.5px] tracking-[0.16em] text-emerald-700 uppercase">
							{col.label}
						</p>
						<h2 class="mt-1.5 font-serif text-2xl font-medium break-words">{detail.fullName}</h2>
						<p class="mt-0.5 text-[13.5px] break-all text-stone-600">
							{detail.email}
							{#if detail.applicationId}
								<span class="text-stone-400">·</span>
								<a
									href="{resolve('/applications')}?application={encodeURIComponent(
										detail.applicationId
									)}"
									class="link break-normal">Application</a
								>
							{/if}
						</p>
					{:else}
						<p class="kicker">Onboarding</p>
					{/if}
				</div>
				<button
					bind:this={closeButton}
					type="button"
					onclick={onClose}
					class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-700 hover:border-ecohubs-dark"
					aria-label="Close details"
				>
					<Icon icon="tabler:x" class="h-4.5 w-4.5" />
				</button>
			</div>

			{#if !detail}
				<div class="flex h-48 items-center justify-center">
					{#if error}
						<p class="text-sm text-rose-800">{error}</p>
					{:else}
						<Icon icon="tabler:loader-2" class="h-8 w-8 animate-spin text-stone-400" />
					{/if}
				</div>
			{:else}
				<!-- Next action -->
				<div class="mt-6 rounded-2xl bg-ecohubs-ivory px-5 py-4.5">
					{#if next === 'dormant'}
						<p class="text-[15px] font-semibold">Set aside: no response</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							Set aside {fmtDate(detail.dormantAt)}{by(detail.dormantBy)}. They stay off the board
							until someone brings them back.
						</p>
						<div class="mt-3.5 flex flex-wrap gap-2">
							<button
								type="button"
								class="btn-primary"
								disabled={dormantBusy}
								onclick={() => toggleDormant(false)}
							>
								<Icon icon="tabler:user-check" class="h-4 w-4" />
								Reactivate
							</button>
						</div>
					{:else if next === 'standby'}
						{@const due = standbyFollowUpDue(detail.stage, detail.standbyUntil)}
						<p class="text-[15px] font-semibold">{due ? 'Check in with them' : 'On standby'}</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							Paused {fmtDate(detail.standbyAt)}{by(detail.standbyBy)}.
							{#if detail.standbyUntil}
								{due
									? `Their follow-up date was ${fmtDate(detail.standbyUntil)}. See whether they want to pick it up again.`
									: `Follow up on ${fmtDate(detail.standbyUntil)}.`}
							{:else}
								No follow-up date set.
							{/if}
						</p>
						<div class="mt-3.5 flex flex-wrap gap-2">
							<button
								type="button"
								class="btn-primary"
								disabled={standbyBusy}
								onclick={() => toggleStandby(false)}
							>
								<Icon icon="tabler:player-play" class="h-4 w-4" />
								Resume
							</button>
						</div>
					{:else if next === 'complete'}
						<p class="text-[15px] font-semibold">Nothing left to do</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							They finished onboarding and the buddy call is
							{detail.buddyCallAt ? 'done' : 'marked not needed'}.
						</p>
					{:else if next === 'remind'}
						<p class="text-[15px] font-semibold">Send a reminder</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							Accepted {agoPhrase(detail.acceptedAt) || 'over a week ago'} and no login yet. A short personal
							note from a steward works better than another automatic email.
						</p>
						<div class="mt-3.5 flex flex-wrap gap-2">
							<button type="button" class="btn-primary" onclick={() => openComposer('reminder')}>
								Write a reminder
							</button>
							<button
								type="button"
								class="btn-secondary bg-white"
								disabled={markBusy}
								onclick={markReminded}
								title="If you already reminded them some other way"
							>
								Mark as reminded
							</button>
						</div>
					{:else if next === 'wait_accepted'}
						<p class="text-[15px] font-semibold">Nothing to do yet</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							Accepted {agoPhrase(detail.acceptedAt) || 'recently'}. If they haven't logged in after
							7 days, this card asks for a reminder.
						</p>
						<div class="mt-3.5 flex flex-wrap gap-2">
							<button
								type="button"
								class="btn-secondary bg-white"
								onclick={() => openComposer('reminder')}
							>
								Write a reminder now
							</button>
						</div>
					{:else if next === 'wait_reminded'}
						<p class="text-[15px] font-semibold">Waiting for them</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							Reminded {fmtDate(detail.reminderSentAt)}{by(detail.reminderSentBy)}. Nothing to do
							until they log in. If another week passes, set them aside.
						</p>
						<div class="mt-3.5 flex flex-wrap gap-2">
							<button
								type="button"
								class="btn-secondary bg-white"
								onclick={() => openComposer('reminder')}
							>
								Send another reminder
							</button>
							<button
								type="button"
								class="btn-secondary bg-white"
								disabled={dormantBusy}
								onclick={() => toggleDormant(true)}
							>
								Set aside
							</button>
						</div>
					{:else if next === 'invite'}
						<p class="text-[15px] font-semibold">Invite them to a buddy call</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							{detail.onboardingCompletedAt
								? `They finished onboarding ${agoPhrase(detail.onboardingCompletedAt)}.`
								: 'They have an account now.'}
							Send the invite below, or mark the call as not needed.
						</p>
						<div
							class="mt-3 rounded-xl border border-stone-200 bg-white px-3.5 py-3 text-[13.5px] leading-relaxed text-stone-700"
						>
							<p class="font-semibold text-ecohubs-text">
								Subject: {detail.buddyCallTemplate.subject}
							</p>
							<p class="mt-1.5 line-clamp-5 whitespace-pre-line">{detail.buddyCallTemplate.body}</p>
						</div>
						<div class="mt-3.5 flex flex-wrap gap-2">
							<button type="button" class="btn-primary" onclick={() => openComposer('buddyCall')}>
								Write the invite
							</button>
							<button
								type="button"
								class="btn-secondary bg-white"
								disabled={skipBusy}
								onclick={() => toggleSkip(true)}
							>
								Not needed
							</button>
						</div>
					{:else if next === 'log'}
						<p class="text-[15px] font-semibold">Log the call</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							Invited {fmtDate(detail.buddyCallInvitedAt)}{by(detail.buddyCallInvitedBy)}. Once you
							have talked, log the date and who held it.
						</p>
						{#if !showLogForm}
							<div class="mt-3.5 flex flex-wrap gap-2">
								<button type="button" class="btn-primary" onclick={openLogForm}>
									Log the call
								</button>
								<button
									type="button"
									class="btn-secondary bg-white"
									disabled={skipBusy}
									onclick={() => toggleSkip(true)}
								>
									Not needed after all
								</button>
							</div>
						{/if}
					{:else if next === 'wait_onboarding'}
						<p class="text-[15px] font-semibold">Waiting for them to finish onboarding</p>
						<p class="mt-1.5 text-sm leading-relaxed text-stone-700">
							The buddy call is {detail.buddyCallAt ? 'done' : 'marked not needed'}. They move to
							Settled in once they finish onboarding.
						</p>
					{/if}

					{#if showLogForm}
						<div class="mt-4 space-y-3 rounded-xl border border-stone-200 bg-white p-3.5">
							<div>
								<label for="log-date" class="mb-1 block text-[13px] text-stone-700">Call date</label
								>
								<input id="log-date" type="date" bind:value={logDate} class="field" />
							</div>
							<div>
								<label for="log-with" class="mb-1 block text-[13px] text-stone-700">
									Who held it
								</label>
								<input
									id="log-with"
									type="text"
									bind:value={logWith}
									placeholder="Steward name"
									class="field"
								/>
							</div>
							<div class="flex flex-wrap justify-end gap-2">
								<button type="button" class="btn-secondary" onclick={() => (showLogForm = false)}>
									Cancel
								</button>
								<button type="button" class="btn-primary" onclick={logBuddyCall} disabled={logBusy}>
									Save the call
								</button>
							</div>
						</div>
					{/if}
				</div>

				{#if error}
					<div
						class="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
						role="alert"
					>
						{error}
					</div>
				{/if}

				<!-- The two steward steps, with every action still reachable -->
				<h3 class="mt-7 mb-2 text-[13.5px] font-semibold">Steps</h3>
				<div class="divide-y divide-stone-100 rounded-2xl border border-stone-200">
					<div class="px-4 py-3">
						<div class="flex items-center gap-2 text-sm font-medium">
							<Icon icon="tabler:mail-forward" class="h-4 w-4 text-stone-500" />
							Login reminder
						</div>
						<p class="mt-1 text-[13px] text-stone-600">
							{detail.reminderSentAt
								? `Sent ${fmtDate(detail.reminderSentAt)}${by(detail.reminderSentBy)}.`
								: 'Not sent yet.'}
						</p>
						<div class="mt-1 flex flex-wrap gap-x-4">
							<button type="button" class={quiet} onclick={() => openComposer('reminder')}>
								{detail.reminderSentAt ? 'Send another reminder' : 'Write a reminder'}
							</button>
						</div>
					</div>
					<div class="px-4 py-3">
						<div class="flex items-center gap-2 text-sm font-medium">
							<Icon icon="tabler:users" class="h-4 w-4 text-stone-500" />
							Buddy call
						</div>
						<div class="mt-1 space-y-0.5 text-[13px] text-stone-600">
							{#if detail.buddyCallInvitedAt}
								<p>Invited {fmtDate(detail.buddyCallInvitedAt)}{by(detail.buddyCallInvitedBy)}.</p>
							{/if}
							{#if detail.buddyCallAt}
								<p class="text-ecohubs-dark">
									Held {fmtDate(detail.buddyCallAt)}{detail.buddyCallWith
										? ` with ${detail.buddyCallWith}`
										: ''}.
								</p>
							{/if}
							{#if detail.buddyCallSkippedAt}
								<p>
									Marked not needed {fmtDate(detail.buddyCallSkippedAt)}{by(
										detail.buddyCallSkippedBy
									)}.
								</p>
							{/if}
							{#if !detail.buddyCallInvitedAt && !detail.buddyCallAt && !detail.buddyCallSkippedAt}
								<p>Not invited yet.</p>
							{/if}
						</div>
						<div class="mt-1 flex flex-wrap gap-x-4">
							<button type="button" class={quiet} onclick={() => openComposer('buddyCall')}>
								{detail.buddyCallInvitedAt ? 'Send another invite' : 'Write the invite'}
							</button>
							{#if !showLogForm}
								<button type="button" class={quiet} onclick={openLogForm}>
									{detail.buddyCallAt ? 'Update the logged call' : 'Log the call'}
								</button>
							{/if}
							{#if detail.buddyCallSkippedAt}
								<button
									type="button"
									class={quiet}
									disabled={skipBusy}
									onclick={() => toggleSkip(false)}
								>
									Undo “not needed”
								</button>
							{:else}
								<button
									type="button"
									class={quiet}
									disabled={skipBusy}
									onclick={() => toggleSkip(true)}
								>
									Mark as not needed
								</button>
							{/if}
						</div>
					</div>
				</div>

				<!-- Notes -->
				<h3 class="mt-7 mb-2 text-[13.5px] font-semibold">Notes</h3>
				<NotesList {onboardingId} notes={detail.notes} onChanged={refresh} />

				<!-- Timeline -->
				<h3 class="mt-7 mb-2 text-[13.5px] font-semibold">What happened so far</h3>
				{#if detail.events.length === 0}
					<p class="text-[13.5px] text-stone-500">Nothing recorded yet.</p>
				{:else}
					<ol class="space-y-2.5 border-l-2 border-stone-200 pl-3.5 text-[13.5px]">
						{#each detail.events as ev (ev.id)}
							<li class="flex gap-2">
								<Icon
									icon={eventIcon[ev.type] ?? 'tabler:point'}
									class="mt-0.5 h-4 w-4 shrink-0 text-stone-400"
								/>
								<span class="min-w-0">
									<span class="font-medium">{ev.detail ?? ev.type}</span>
									<span class="text-stone-600">
										· {fmtDate(ev.createdAt)}{ev.actor ? ` · ${ev.actor}` : ''}
									</span>
								</span>
							</li>
						{/each}
					</ol>
				{/if}

				<!-- Parking -->
				<div class="mt-7 border-t border-stone-100 pt-4">
					{#if showStandbyForm && !detail.standbyAt}
						<div class="space-y-3 rounded-2xl border border-stone-200 p-4">
							<p class="text-sm font-semibold">Put on standby</p>
							<div>
								<label for="standby-until" class="mb-1 block text-[13px] text-stone-700">
									Follow up on (optional)
								</label>
								<input id="standby-until" type="date" bind:value={standbyUntil} class="field" />
								<p class="mt-1 text-[12.5px] text-stone-500">
									If you set a date, the card asks for a check-in once it arrives.
								</p>
							</div>
							<div class="flex flex-wrap justify-end gap-2">
								<button
									type="button"
									class="btn-secondary"
									onclick={() => {
										showStandbyForm = false;
										standbyUntil = '';
									}}
								>
									Cancel
								</button>
								<button
									type="button"
									class="btn-primary"
									disabled={standbyBusy}
									onclick={() => toggleStandby(true)}
								>
									Put on standby
								</button>
							</div>
						</div>
					{/if}
					<div class="flex flex-wrap gap-x-5">
						{#if detail.standbyAt}
							{#if next !== 'standby'}
								<button
									type="button"
									class={quiet}
									disabled={standbyBusy}
									onclick={() => toggleStandby(false)}
								>
									Resume from standby
								</button>
							{/if}
						{:else if !showStandbyForm}
							<button
								type="button"
								class={quiet}
								onclick={() => (showStandbyForm = true)}
								title="For someone who asked for a break and plans to come back"
							>
								Put on standby
							</button>
						{/if}
						{#if detail.dormantAt}
							{#if next !== 'dormant'}
								<button
									type="button"
									class={quiet}
									disabled={dormantBusy}
									onclick={() => toggleDormant(false)}
								>
									Reactivate
								</button>
							{/if}
						{:else}
							<button
								type="button"
								class={quiet}
								disabled={dormantBusy}
								onclick={() => toggleDormant(true)}
								title="Takes them off the active board. You can bring them back later."
							>
								Set aside: no response
							</button>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>
</div>

{#if composerOpen && detail}
	<EmailComposerModal
		kind={composerKind}
		{onboardingId}
		recipientEmail={detail.email}
		initialSubject={detail.buddyCallTemplate.subject}
		initialBody={detail.buddyCallTemplate.body}
		expectedSentAt={composerKind === 'reminder' ? detail.reminderSentAt : detail.buddyCallInvitedAt}
		onClose={() => (composerOpen = false)}
		onDone={onComposerDone}
		onConflict={refresh}
	/>
{/if}
