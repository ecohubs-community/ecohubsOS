<script lang="ts">
	import { markSubStepCompletedById } from '$lib/onboarding/stepManager';
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';

	type Status = 'idle' | 'loading' | 'error' | 'pending-return';

	/** Called once the account is linked, so the onboarding step can close this. */
	let { onDone }: { onDone?: () => void } = $props();

	let status = $state<Status>('idle');
	let verifying = $state(false);
	let errorMessage = $state('');
	let joinUrl = $state<string | null>(null);
	let alreadyMember = $state(false);
	let workspaceUrl = $state<string | null>(null);
	let puckstackUserId = $state<string | null>(null);

	function markCompleteAndClose() {
		markSubStepCompletedById('puckstack-signup');
		// `puckstack-copy-id` is retired but historical onboarding flows
		// still reference it — mark it complete too so existing in-progress
		// users don't get stuck on it.
		markSubStepCompletedById('puckstack-copy-id');
		onDone?.();
	}

	async function handleJoin() {
		status = 'loading';
		errorMessage = '';

		try {
			// The server reads the user's stored invite token from the DB,
			// so the client doesn't need to track or pass it.
			const response = await fetch('/api/puckstack/invitation', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});

			const data = await response.json();

			if (!response.ok || !data.success) {
				throw new Error(data.error || 'Failed to generate invitation');
			}

			if (data.alreadyMember) {
				alreadyMember = true;
				workspaceUrl = data.workspaceUrl;
				puckstackUserId = data.puckstackUserId ?? null;
				status = 'idle';
				if (puckstackUserId) {
					markSubStepCompletedById('puckstack-signup');
					markSubStepCompletedById('puckstack-copy-id');
				}
			} else if (data.joinUrl) {
				joinUrl = data.joinUrl;
				window.open(data.joinUrl, '_blank', 'noopener,noreferrer');
				status = 'pending-return';
			} else {
				throw new Error('No join URL returned');
			}
		} catch (err) {
			status = 'error';
			errorMessage = err instanceof Error ? err.message : 'Something went wrong';
		}
	}

	/**
	 * Called after the user reports they've completed Puckstack signup.
	 * Re-hits the proxy — Puckstack should now report alreadyMember=true
	 * and we capture the User ID + auto-complete both substeps.
	 */
	async function verifyMembership() {
		verifying = true;
		errorMessage = '';
		try {
			const response = await fetch('/api/puckstack/invitation', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});
			const data = await response.json();

			if (!response.ok || !data.success) {
				throw new Error(data.error || 'Verification failed');
			}

			if (data.alreadyMember && data.puckstackUserId) {
				puckstackUserId = data.puckstackUserId;
				alreadyMember = true;
				workspaceUrl = data.workspaceUrl;
				markSubStepCompletedById('puckstack-signup');
				markSubStepCompletedById('puckstack-copy-id');
				status = 'idle';
			} else if (data.alreadyMember) {
				// User is on Puckstack but we couldn't extract their ID — fall
				// back gracefully: at least mark signup done.
				alreadyMember = true;
				workspaceUrl = data.workspaceUrl;
				markSubStepCompletedById('puckstack-signup');
				status = 'idle';
				errorMessage =
					"You're a member but we couldn't auto-detect your Puckstack User ID. Please copy it manually from your Puckstack profile.";
			} else if (data.joinUrl) {
				// Invitation was re-issued (e.g. previous one expired). Server
				// has already persisted the new token; we just update the
				// joinUrl so the "Reopen invitation link" button is fresh.
				joinUrl = data.joinUrl;
				status = 'pending-return';
				errorMessage =
					'Your previous invitation link expired — we issued a fresh one. Please open it and accept the invitation.';
			} else {
				errorMessage =
					"We couldn't find your Puckstack account yet. Please complete signup in the other tab and try again.";
			}
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Verification failed';
		} finally {
			verifying = false;
		}
	}

	function openGenericJoin() {
		window.open('https://puckstack.xyz/join', '_blank', 'noopener,noreferrer');
	}

	// On mount: probe the server. If the user is already linked, we
	// short-circuit to the "you're a member" view; if a stored invitation
	// is still pending, we land directly in pending-return so the user
	// sees the explainer + Verify button instead of the initial Join CTA.
	async function bootstrap() {
		try {
			const response = await fetch('/api/puckstack/invitation', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});
			const data = await response.json();
			if (!response.ok || !data.success) return; // stay on idle, fall through to manual
			if (data.alreadyMember) {
				alreadyMember = true;
				workspaceUrl = data.workspaceUrl;
				puckstackUserId = data.puckstackUserId ?? null;
				if (puckstackUserId) {
					markSubStepCompletedById('puckstack-signup');
					markSubStepCompletedById('puckstack-copy-id');
				}
			} else if (data.joinUrl) {
				// Stored invitation is still pending — surface the verify view
				// without re-opening the join tab automatically.
				joinUrl = data.joinUrl;
				status = 'pending-return';
			}
		} catch {
			// Network blip on bootstrap — leave the user on the idle CTA.
		}
	}

	// While we're waiting for the user to come back from the Puckstack tab,
	// auto-verify on window focus. This collapses the happy path to a single
	// ecohubsOS click — the user accepts the invite on Puckstack, switches
	// back, and verification runs silently.
	onMount(() => {
		bootstrap();
		const onFocus = () => {
			if (status === 'pending-return' && !verifying && !alreadyMember) {
				verifyMembership();
			}
		};
		window.addEventListener('focus', onFocus);
		return () => window.removeEventListener('focus', onFocus);
	});

	function openWorkspace() {
		if (workspaceUrl) {
			window.open(workspaceUrl, '_blank', 'noopener,noreferrer');
		}
	}
</script>

<!-- Shown in the onboarding wizard's dialog, whose title bar names it. -->
<div class="p-6 sm:p-7">
	<p class="text-[15px] leading-relaxed text-stone-600">
		Puckstack is the task and rewards platform we use to organize contributions.
	</p>

	{#if alreadyMember}
		<div class="mt-6 flex flex-col items-center text-center">
			<span
				class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-ecohubs-dark"
			>
				<Icon icon="tabler:circle-check" class="h-7 w-7" />
			</span>
			<h3 class="mt-4 font-serif text-xl font-medium">You're in the EcoHubs workspace</h3>
			{#if puckstackUserId}
				<p class="mt-1.5 text-sm text-stone-600">Your Puckstack account is linked.</p>
			{/if}
			{#if errorMessage}
				<p
					class="mt-4 max-w-sm rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-sm text-amber-900"
				>
					{errorMessage}
				</p>
			{/if}
			<div class="mt-6 flex flex-wrap justify-center gap-3">
				<button type="button" onclick={markCompleteAndClose} class="btn-primary">
					Continue to the next step
				</button>
				<button type="button" onclick={openWorkspace} class="btn-secondary">
					<Icon icon="tabler:external-link" class="h-4 w-4" />
					Open the workspace
				</button>
			</div>
		</div>
	{:else if status === 'pending-return' && joinUrl}
		<div class="mt-6">
			<h3 class="font-serif text-xl font-medium">Finish on Puckstack</h3>
			<p class="mt-1.5 text-sm text-stone-600">
				Your invitation opened in a new tab. On Puckstack:
			</p>

			<ol class="mt-3 space-y-2 text-[15px] text-stone-700">
				<li class="flex items-start gap-3">
					<span class="mt-0.5 shrink-0 font-mono text-xs text-stone-500">1.</span>
					<span>Sign in with your Google or GitHub account, or sign up if you need to.</span>
				</li>
				<li class="flex items-start gap-3">
					<span class="mt-0.5 shrink-0 font-mono text-xs text-stone-500">2.</span>
					<span>Click <strong class="font-semibold">Accept invitation</strong>.</span>
				</li>
				<li class="flex items-start gap-3">
					<span class="mt-0.5 shrink-0 font-mono text-xs text-stone-500">3.</span>
					<span>Come back to this tab. We link your account when you do.</span>
				</li>
			</ol>

			{#if errorMessage}
				<div
					class="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
				>
					<Icon icon="tabler:alert-circle" class="mt-0.5 h-4 w-4 shrink-0" />
					<span>{errorMessage}</span>
				</div>
			{/if}

			<div class="mt-6 flex flex-wrap items-center gap-3">
				<button type="button" onclick={verifyMembership} disabled={verifying} class="btn-primary">
					{#if verifying}
						<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
						Checking…
					{:else}
						<Icon icon="tabler:refresh" class="h-4 w-4" />
						Check my membership
					{/if}
				</button>
				<button
					type="button"
					onclick={() => window.open(joinUrl!, '_blank', 'noopener,noreferrer')}
					class="btn-secondary"
				>
					Open the invitation again
				</button>
			</div>
		</div>
	{:else}
		<p class="mt-3 text-[15px] leading-relaxed text-stone-600">
			You'll make a free Puckstack account by signing in with Google or GitHub, so there is no new
			password.
		</p>

		<div class="mt-5 rounded-2xl bg-ecohubs-ivory p-5">
			<h3 class="kicker">What you get</h3>
			<ul class="mt-3 space-y-2 text-[15px] text-stone-700">
				<li class="flex items-start gap-2">
					<Icon icon="tabler:check" class="mt-1 h-4 w-4 shrink-0 text-ecohubs-primary" />
					<span>Access to community tasks and bounties</span>
				</li>
				<li class="flex items-start gap-2">
					<Icon icon="tabler:check" class="mt-1 h-4 w-4 shrink-0 text-ecohubs-primary" />
					<span>ECO tokens for completed work</span>
				</li>
				<li class="flex items-start gap-2">
					<Icon icon="tabler:check" class="mt-1 h-4 w-4 shrink-0 text-ecohubs-primary" />
					<span>Levels and achievements as you contribute</span>
				</li>
				<li class="flex items-start gap-2">
					<Icon icon="tabler:check" class="mt-1 h-4 w-4 shrink-0 text-ecohubs-primary" />
					<span>Quests you work on with other members</span>
				</li>
			</ul>
		</div>

		{#if status === 'error' && errorMessage}
			<div
				role="alert"
				class="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
			>
				<Icon icon="tabler:alert-circle" class="mt-0.5 h-4 w-4 shrink-0" />
				<div>
					<span>{errorMessage}</span>
					<button
						type="button"
						onclick={openGenericJoin}
						class="mt-1 block min-h-8 text-sm underline underline-offset-2 hover:text-rose-900"
					>
						Sign up on Puckstack directly instead
					</button>
				</div>
			</div>
		{/if}

		<button
			type="button"
			onclick={handleJoin}
			disabled={status === 'loading'}
			class="btn-primary mt-6 w-full py-3 text-[15px]"
		>
			{#if status === 'loading'}
				<Icon icon="tabler:loader-2" class="h-5 w-5 animate-spin" />
				Preparing your invitation…
			{:else}
				Join the EcoHubs workspace
			{/if}
		</button>

		<div class="mt-4 flex flex-col items-center gap-1 text-sm">
			<button
				type="button"
				onclick={openGenericJoin}
				class="min-h-10 text-stone-600 underline underline-offset-2 hover:text-ecohubs-dark"
			>
				Already have an account? Sign in to Puckstack
			</button>
			<button
				type="button"
				onclick={verifyMembership}
				disabled={verifying}
				class="min-h-10 text-stone-600 underline underline-offset-2 hover:text-ecohubs-dark disabled:opacity-50"
			>
				{verifying ? 'Checking…' : 'Already joined the workspace? Check now'}
			</button>
		</div>
	{/if}
</div>
