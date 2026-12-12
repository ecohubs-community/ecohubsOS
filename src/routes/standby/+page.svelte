<script lang="ts">
	import Icon from '@iconify/svelte';
	import StandaloneFrame from '$lib/components/StandaloneFrame.svelte';

	let { data } = $props();

	let reason = $state('');
	let submitting = $state(false);
	let submitError = $state<string | null>(null);
	let submitted = $state(false);

	// NB: not named `state` — that shadows the $state rune in this scope.
	const requestState = $derived(data.reactivation.state);

	async function submit() {
		submitError = null;
		submitting = true;
		try {
			const res = await fetch('/api/membership/reactivation', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reason })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(body.message ?? 'Could not submit your request');
			}
			submitted = true;
		} catch (err) {
			submitError = err instanceof Error ? err.message : 'Could not submit your request';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>Membership on standby — ecohubsOS</title></svelte:head>

<StandaloneFrame>
	<div class="mx-auto max-w-xl px-5 pt-12 pb-16 sm:pt-20">
		<div class="card p-7 sm:p-8">
			<span
				class="flex h-11 w-11 items-center justify-center rounded-full bg-ecohubs-ivory text-ecohubs-dark"
			>
				<Icon icon="tabler:player-pause" class="h-5 w-5" />
			</span>
			<h1 class="mt-4 font-serif text-[2rem] leading-tight font-medium tracking-tight">
				{data.openCase ? 'Your membership is suspended' : 'Your membership is on standby'}
			</h1>

			<div class="mt-4 space-y-3 text-[15px] leading-relaxed text-stone-700">
				{#if data.standbyReason && !data.openCase}
					<p class="text-sm text-stone-500">Noted at the time: {data.standbyReason}</p>
				{/if}

				{#if data.openCase}
					<p>
						Your membership is suspended while the community considers a concern that was raised
						about it. A steward will be in touch, and you'll hear the outcome by email.
					</p>
					<p class="text-sm text-stone-500">
						{data.openCase.status === 'needs_review'
							? 'The vote finished without a clear result, so a steward is reviewing it now.'
							: 'The vote is open for three days.'}
					</p>
					<p class="text-sm text-stone-500">
						If you'd like to respond, reply to any email from us. It reaches a real person.
					</p>
				{:else if submitted || requestState === 'pending'}
					<p>
						Your request is with the community. Active members have three days to vote, and we'll
						email you the result.
					</p>
					<p class="text-sm text-stone-500">
						You won't see the vote itself while it runs. That's deliberate: it keeps the decision
						free of campaigning, in either direction.
					</p>
				{:else if requestState === 'needs_review'}
					<p>
						Your request needs a closer look from a steward. They'll be in touch, and there's
						nothing more for you to do right now.
					</p>
				{:else if data.reactivation.cooldownUntil}
					<p>Your last request wasn't approved.</p>
					<p class="text-sm text-stone-500">
						You can ask again after {new Date(
							data.reactivation.cooldownUntil
						).toLocaleDateString()}.
					</p>
				{:else}
					<p>
						To reactivate your membership, tell us a little about why. We'll put it to the community
						as a three-day vote and email you the result.
					</p>
					<label class="mt-6 block">
						<span class="mb-1.5 block text-sm font-medium text-stone-800">Your reason</span>
						<textarea
							bind:value={reason}
							rows="5"
							maxlength="2000"
							placeholder="What you'd like to pick up again, and what changed…"
							class="field resize-y"
						></textarea>
					</label>

					{#if submitError}
						<p role="alert" class="mt-3 text-sm text-rose-700">{submitError}</p>
					{/if}

					<button
						type="button"
						class="btn-primary mt-5"
						onclick={submit}
						disabled={submitting || reason.trim().length < 10}
					>
						{submitting ? 'Sending…' : 'Send request'}
					</button>
				{/if}
			</div>
		</div>
	</div>
</StandaloneFrame>
