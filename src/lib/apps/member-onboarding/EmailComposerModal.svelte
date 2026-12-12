<script lang="ts">
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { portal } from '$lib/actions/portal';
	import { alreadyDoneMessage } from './types';

	// Rendered only while active (parent guards with {#if}), so initialization
	// happens on mount rather than via an $effect watching an `open` prop.
	let {
		kind,
		onboardingId,
		recipientEmail,
		initialSubject = '',
		initialBody = '',
		expectedSentAt,
		onClose,
		onDone,
		onConflict
	}: {
		kind: 'reminder' | 'buddyCall';
		onboardingId: string;
		recipientEmail: string;
		initialSubject?: string;
		initialBody?: string;
		/**
		 * When the reminder was last sent / the invite last went out, as this
		 * steward's board showed it (null = never). Sent with the request so the
		 * server can refuse if someone else got there first.
		 */
		expectedSentAt?: string | null;
		onClose: () => void;
		onDone: () => void;
		/** Called after a 409: someone else already did it. Refresh, don't retry. */
		onConflict?: () => void;
	} = $props();

	let subject = $state('');
	let body = $state('');
	let loading = $state(false);
	let busy = $state<null | 'send' | 'mark' | 'copy'>(null);
	let error = $state<string | null>(null);
	let copied = $state(false);
	let conflict = $state(false);
	// Captured once, at open: the value this steward last saw.
	let expected: string | null | undefined;

	const endpoint = $derived(
		kind === 'reminder'
			? `/api/onboarding-board/${onboardingId}/reminder`
			: `/api/onboarding-board/${onboardingId}/buddy-call/invite`
	);
	const title = $derived(kind === 'reminder' ? 'Login reminder' : 'Buddy call invitation');

	onMount(() => {
		expected = expectedSentAt;
		if (kind === 'reminder') {
			loadReminderTemplate();
		} else {
			subject = initialSubject;
			body = initialBody;
		}
	});

	async function loadReminderTemplate() {
		loading = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/enrollment-link`);
			if (!res.ok) throw new Error('Could not create an enrollment link');
			const data = await res.json();
			subject = data.template.subject;
			body = data.template.body;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not load the template';
		} finally {
			loading = false;
		}
	}

	async function copyToClipboard() {
		busy = 'copy';
		try {
			await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
			copied = true;
			setTimeout(() => (copied = false), 2500);
		} catch {
			error = 'Could not copy to clipboard';
		} finally {
			busy = null;
		}
	}

	async function submit(mode: 'send' | 'mark') {
		if (busy || conflict) return;
		if (mode === 'send' && (!subject.trim() || !body.trim())) {
			error = 'Add a subject and a message before sending.';
			return;
		}
		busy = mode;
		error = null;
		const expectedKey =
			kind === 'reminder' ? 'expectedReminderSentAt' : 'expectedBuddyCallInvitedAt';
		try {
			const res = await fetch(endpoint, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					mode,
					subject,
					body,
					...(expected !== undefined ? { [expectedKey]: expected } : {})
				})
			});
			if (res.status === 409) {
				// Someone else already did it. Say who, refresh, and stop here.
				const data = await res.json().catch(() => ({}));
				conflict = true;
				error = alreadyDoneMessage(data);
				onConflict?.();
				return;
			}
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || 'That did not work. Try again.');
			}
			onDone();
		} catch (e) {
			error = e instanceof Error ? e.message : 'That did not work. Try again.';
		} finally {
			busy = null;
		}
	}

	function handleBackdrop(e: MouseEvent) {
		if (e.target === e.currentTarget) onClose();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	class="fixed inset-0 z-[10000] flex items-end justify-center bg-stone-900/30 p-0 sm:items-center sm:p-4"
	use:portal
	role="presentation"
	onclick={handleBackdrop}
>
	<div
		class="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-stone-200 bg-white text-ecohubs-text sm:max-h-[90vh] sm:rounded-3xl"
		role="dialog"
		aria-modal="true"
		aria-labelledby="composer-title"
	>
		<div class="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4 sm:px-6">
			<div class="min-w-0">
				<h2 id="composer-title" class="font-serif text-xl font-medium">{title}</h2>
				<p class="truncate text-[13px] text-stone-600">To {recipientEmail}</p>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-stone-200 text-stone-700 hover:border-ecohubs-dark"
				aria-label="Close"
			>
				<Icon icon="tabler:x" class="h-4.5 w-4.5" />
			</button>
		</div>

		<div class="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
			{#if loading}
				<div class="flex h-40 items-center justify-center">
					<Icon icon="tabler:loader-2" class="h-7 w-7 animate-spin text-stone-400" />
				</div>
			{:else}
				{#if kind === 'reminder'}
					<div
						class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ecohubs-ivory px-3.5 py-2.5"
					>
						<span class="text-[13px] text-stone-700">
							The message includes a new single-use enrollment link.
						</span>
						<button
							type="button"
							onclick={loadReminderTemplate}
							disabled={busy !== null}
							class="inline-flex min-h-10 items-center gap-1 text-[13px] font-medium text-ecohubs-dark hover:text-ecohubs-deep disabled:opacity-50"
						>
							<Icon icon="tabler:refresh" class="h-3.5 w-3.5" />
							New link
						</button>
					</div>
				{/if}

				<div>
					<label for="composer-subject" class="mb-1 block text-[13px] font-medium text-stone-700">
						Subject
					</label>
					<input id="composer-subject" type="text" bind:value={subject} class="field" />
				</div>

				<div>
					<label for="composer-body" class="mb-1 block text-[13px] font-medium text-stone-700">
						Message <span class="font-normal text-stone-500">(edit it as much as you like)</span>
					</label>
					<textarea
						id="composer-body"
						bind:value={body}
						rows={14}
						class="field resize-y font-mono text-[13px] leading-relaxed"
					></textarea>
				</div>

				{#if error}
					<div
						class="rounded-2xl border px-4 py-3 text-sm {conflict
							? 'border-amber-200 bg-amber-50 text-amber-900'
							: 'border-rose-200 bg-rose-50 text-rose-800'}"
						role="alert"
					>
						{error}
						{#if conflict}
							<span class="mt-1 block text-[13px] text-stone-700">
								Nothing was sent. The board has been refreshed.
							</span>
						{/if}
					</div>
				{/if}
			{/if}
		</div>

		<div
			class="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-5 py-4 sm:px-6"
		>
			<button
				type="button"
				onclick={copyToClipboard}
				disabled={busy !== null || loading}
				class="btn-secondary"
			>
				<Icon icon={copied ? 'tabler:check' : 'tabler:copy'} class="h-4 w-4" />
				{copied ? 'Copied' : 'Copy'}
			</button>
			<div class="flex flex-wrap items-center gap-2">
				{#if conflict}
					<button type="button" onclick={onClose} class="btn-primary">Close</button>
				{:else}
					<button
						type="button"
						onclick={() => submit('mark')}
						disabled={busy !== null || loading}
						class="btn-secondary"
						title="Record it as sent, if you sent it yourself"
					>
						{#if busy === 'mark'}
							<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
						{:else}
							<Icon icon="tabler:check" class="h-4 w-4" />
						{/if}
						Mark as sent
					</button>
					<button
						type="button"
						onclick={() => submit('send')}
						disabled={busy !== null || loading}
						class="btn-primary"
					>
						{#if busy === 'send'}
							<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
						{:else}
							<Icon icon="tabler:send" class="h-4 w-4" />
						{/if}
						Send now
					</button>
				{/if}
			</div>
		</div>
	</div>
</div>
