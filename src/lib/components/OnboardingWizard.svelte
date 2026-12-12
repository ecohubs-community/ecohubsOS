<script lang="ts">
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';
	import { fade } from 'svelte/transition';
	import {
		createDefaultSteps,
		loadSteps,
		saveSteps,
		isSubStepEnabled,
		markSubStepCompleted,
		getActionButton,
		performAction,
		applyProgress,
		extractProgress,
		withoutServerVerified
	} from '$lib/onboarding/stepManager';
	import type { Step, SubStep, OnboardingProgress } from '$lib/onboarding/stepManager';
	import OnboardingAppFrame from './OnboardingAppFrame.svelte';
	import OnboardingComplete from './OnboardingComplete.svelte';
	import OnboardingManifesto from './OnboardingManifesto.svelte';
	import OnboardingProfileFields from './OnboardingProfileFields.svelte';
	import PuckstackIllustration from './onboarding-illustrations/PuckstackIllustration.svelte';
	import DiscordIllustration from './onboarding-illustrations/DiscordIllustration.svelte';
	import PuckstackSignup from '$lib/apps/puckstack-signup/PuckstackSignup.svelte';
	import StandaloneFrame from './StandaloneFrame.svelte';
	import { auth } from '$lib/auth.svelte';
	import type { Component } from 'svelte';

	// The few components a wizard step can open in a dialog. The old app
	// registry is gone, so the wizard keeps its own short list.
	const STEP_APPS: Record<string, { component: Component; title: string }> = {
		'puckstack-signup': { component: PuckstackSignup, title: 'Join EcoHubs on Puckstack' }
	};

	// What the page says about each step. The step tree (ids, order, what
	// counts as done) stays in stepManager; this is only the wording, kept
	// here so the copy matches the page around it.
	const STEP_COPY: Record<
		string,
		{ listTitle: string; note: string; title: string; intro: string }
	> = {
		manifesto: {
			listTitle: 'Sign the manifesto',
			note: 'About two minutes to read',
			title: 'Sign the manifesto',
			intro:
				"It's what we agree on before anything else. Read it to the end, then press and hold the button to sign."
		},
		profile: {
			listTitle: 'Your profile',
			note: 'Optional',
			title: 'Your profile',
			intro:
				'We filled in what we could from your application. Change what you like, or skip it and finish later on your profile page.'
		},
		puckstack: {
			listTitle: 'Puckstack account',
			note: 'For tasks, for now',
			title: 'Make a Puckstack account',
			intro:
				"Our task board runs on Puckstack for now. It's where you pick up work and earn XP and ECO. The board will move into ecohubsOS later, and your points will come with it."
		},
		discord: {
			listTitle: 'Discord',
			note: 'Connect and say hello',
			title: 'Join us on Discord',
			intro:
				'Day-to-day conversation happens on Discord. Connecting your account gives you the Member role there.'
		}
	};

	const SUBSTEP_COPY: Record<string, { title: string; note: string; action: string }> = {
		'puckstack-signup': {
			title: 'Make your Puckstack account',
			note: 'You sign in to Puckstack with Google or GitHub, so there is no new password.',
			action: 'Make my account'
		},
		'discord-connect': {
			title: 'Connect your Discord account',
			note: 'Opens Discord to confirm, then brings you back here.',
			action: 'Connect Discord'
		},
		'discord-introduce': {
			title: 'Say hello in the community',
			note: "Where you are, what brought you, what you'd like to work on. Tick this off once you've posted.",
			action: 'Mark as done'
		}
	};

	function getAppDef(appId: string): { component: Component; title: string } | null {
		return STEP_APPS[appId] ?? null;
	}

	let {
		serverProgress = {},
		userName = 'Member'
	}: {
		serverProgress?: OnboardingProgress;
		userName?: string;
	} = $props();

	// Welcome screen name: prefer the displayName the user entered in
	// the profile step (live in the auth store after profile save),
	// then the prop value (their Authentik name), then a safe default.
	let welcomeName = $derived(auth.user?.displayName?.trim() || userName || 'Member');
	let firstName = $derived(welcomeName.split(/\s+/)[0] || welcomeName);

	// State
	let steps = $state<Step[]>(createDefaultSteps());
	let currentStepIndex = $state(0);
	let activeApp = $state<{ component: Component; title: string } | null>(null);
	let showCompletion = $state(false);
	// Shown on the Discord step after a failed or cancelled connect.
	let discordNotice = $state<string | null>(null);
	// Shown by the Finish button when the server refuses completion.
	let completeError = $state<string | null>(null);

	// Reference to the inline profile fields component, so the wizard
	// can drive its save() from the Next button.
	let profileFields = $state<{ save: () => Promise<void>; isBusy: () => boolean } | null>(null);
	let isSavingProfile = $state(false);

	// Derived
	let currentStep = $derived(steps[currentStepIndex]);
	let allDone = $derived(steps.every((s) => s.completed));
	// Profile step lets the user advance unconditionally — the Next click
	// itself saves the form. All other steps still gate on completion.
	let canGoNext = $derived(
		currentStepIndex < steps.length - 1 &&
			(currentStep?.completed || currentStep?.id === 'profile') &&
			!isSavingProfile
	);
	let canGoBack = $derived(currentStepIndex > 0);

	// Find the first incomplete step index (the "frontier")
	let frontierIndex = $derived.by(() => {
		const idx = steps.findIndex((s) => !s.completed);
		return idx === -1 ? steps.length - 1 : idx;
	});

	function goToStep(index: number) {
		// Can go back to any completed step, or go to the frontier
		if (index <= frontierIndex) {
			currentStepIndex = index;
		}
	}

	async function goNext() {
		if (!canGoNext) return;
		// Profile step: trigger the inline form's save before advancing.
		// On success the form fires onSaved (which marks the substep done
		// and advances frontier). On failure the form surfaces the error
		// inline and we stay on the step.
		if (currentStep?.id === 'profile' && profileFields) {
			isSavingProfile = true;
			try {
				await profileFields.save();
			} catch {
				// Error already shown inline by the component.
				return;
			} finally {
				isSavingProfile = false;
			}
		}
		currentStepIndex++;
	}

	function goBack() {
		if (canGoBack) {
			currentStepIndex--;
		}
	}

	async function handleSubAction(stepId: string, sub: SubStep) {
		const btn = getActionButton(sub);
		const result = await performAction(sub);

		if (result === 'app' && btn?.appId) {
			const appDef = getAppDef(btn.appId);
			if (appDef) {
				activeApp = appDef;
			}
		} else if (result === 'discord') {
			// Redirect to Discord OAuth with returnTo=/onboarding
			window.location.href = '/api/discord/auth?returnTo=/onboarding';
		} else if (result === 'done') {
			steps = markSubStepCompleted(steps, stepId, sub.id);
			refreshFromLocalStorage();
		}
	}

	function handleSubSkip(stepId: string, sub: SubStep) {
		// Optional substep — mark complete and let the wizard advance.
		// Uses markSubStepCompleted (not …ById) so we can refresh local
		// state synchronously and recompute frontier/canGoNext immediately.
		steps = markSubStepCompleted(steps, stepId, sub.id);
		refreshFromLocalStorage();
	}

	// "Skip for now" on the profile step: the substep is optional, so it is
	// marked done without saving the form, exactly like any optional substep.
	function skipProfile() {
		const sub = steps.find((s) => s.id === 'profile')?.subSteps?.[0];
		if (sub) handleSubSkip('profile', sub);
	}

	function markManifestoSubstepDone() {
		steps = markSubStepCompleted(steps, 'manifesto', 'manifesto-sign');
	}

	function markProfileSubstepDone() {
		// Just update local state — markSubStepCompleted already wrote to
		// localStorage and queued the server sync. Calling
		// refreshFromLocalStorage() here would re-trigger its auto-advance
		// branch, which combined with goNext's own currentStepIndex++ would
		// skip past intermediate already-completed steps (e.g. landing on
		// Discord after profile when Puckstack is already complete).
		steps = markSubStepCompleted(steps, 'profile', 'profile-setup');
	}

	function closeApp() {
		activeApp = null;
	}

	function refreshFromLocalStorage() {
		steps = loadSteps();
		// Auto-advance to frontier if current step is complete
		if (steps[currentStepIndex]?.completed && currentStepIndex < frontierIndex) {
			currentStepIndex = frontierIndex;
		}
	}

	async function handleComplete() {
		completeError = null;
		const response = await fetch('/api/onboarding/complete', { method: 'POST' });
		if (response.ok) {
			window.location.href = '/';
			return;
		}
		// Used to fail silently, leaving the member on the welcome screen with a
		// button that did nothing.
		const body = await response.json().catch(() => null);
		completeError = body?.message ?? 'Could not finish setup. Please try again.';
		showCompletion = false;
	}

	function handleFinishSetup() {
		showCompletion = true;
	}

	onMount(() => {
		// 1. Merge server + local progress
		const localSteps = loadSteps();
		// Server-verified steps (Discord) only count when the server says so —
		// a stale or hand-edited localStorage entry must not tick them.
		const localProgress = withoutServerVerified(extractProgress(localSteps));
		const mergedProgress: OnboardingProgress = { ...localProgress, ...serverProgress };

		// 2. Apply to fresh step tree
		steps = applyProgress(createDefaultSteps(), mergedProgress);
		saveSteps(steps);

		// 3. Migrate local-only entries to server
		const newForServer: OnboardingProgress = {};
		for (const [key, value] of Object.entries(localProgress)) {
			if (!serverProgress[key]) {
				newForServer[key] = value;
			}
		}
		if (Object.keys(newForServer).length > 0) {
			fetch('/api/onboarding/progress', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ completedSteps: newForServer })
			}).catch(() => {});
		}

		// 4. Set initial step to the first incomplete one
		currentStepIndex = frontierIndex;

		// 5. Handle Discord OAuth return. A successful connect is already in
		//    `serverProgress` (the callback records it once the role is granted),
		//    so there is nothing to mark here — only failures to explain.
		if (browser) {
			const discordResult = new URLSearchParams(window.location.search).get('discord');
			if (discordResult === 'failed') {
				discordNotice =
					"Discord is connected, but we couldn't give you the Member role. Please try again — if it keeps failing, tell a steward.";
			} else if (discordResult === 'already_linked') {
				discordNotice =
					'Your account is already linked to a different Discord account. Ask a steward if you need to change it.';
			} else if (discordResult === 'denied') {
				discordNotice = 'Discord connection was cancelled. Connect again when you are ready.';
			}
			if (discordResult) {
				window.history.replaceState({}, '', window.location.pathname);
			}
		}

		// 6. Listen for step completion events from apps
		const handleStepCompleted = () => {
			refreshFromLocalStorage();
			// Auto-close the app frame after a brief delay
			setTimeout(() => {
				activeApp = null;
			}, 800);
		};
		window.addEventListener('onboarding-step-completed', handleStepCompleted);

		return () => {
			window.removeEventListener('onboarding-step-completed', handleStepCompleted);
		};
	});

	let isLastStep = $derived(currentStepIndex === steps.length - 1);
	let currentCopy = $derived(currentStep ? STEP_COPY[currentStep.id] : undefined);
	let currentOptional = $derived(currentStep?.subSteps?.every((s) => s.optional) ?? false);
	let blockedHint = $derived(
		currentStep?.id === 'manifesto'
			? 'Sign the manifesto to continue.'
			: 'Finish the tasks above to continue.'
	);
</script>

<StandaloneFrame>
	{#snippet aside()}
		{#if showCompletion}
			All done
		{:else}
			<span class="hidden sm:inline">Setting up your membership &middot;&nbsp;</span>Step {currentStepIndex +
				1}
			of {steps.length}
		{/if}
	{/snippet}

	<div class="mx-auto max-w-[1100px] px-5 pt-10 pb-16 sm:px-6 sm:pt-11 sm:pb-20">
		<h1 class="font-serif text-[2rem] leading-tight font-medium tracking-tight sm:text-[2.5rem]">
			Welcome to EcoHubs, <span class="story">{firstName}</span>.
		</h1>
		<p class="mt-3 max-w-[640px] text-base leading-relaxed text-stone-600 sm:text-[17px]">
			Your application was accepted. Four short steps and you're a member. You can stop and come
			back; we keep your place.
		</p>

		<div class="mt-8 flex flex-col gap-6 sm:mt-9 lg:flex-row lg:items-start lg:gap-8">
			<!-- Step indicator: four across on phones and tablets, a list beside
			     the card on wide screens. Steps up to the first unfinished one can
			     be revisited. -->
			<ol class="grid grid-cols-4 gap-1 lg:flex lg:w-[270px] lg:shrink-0 lg:flex-col">
				{#each steps as step, i (step.id)}
					{@const isCurrent = i === currentStepIndex && !showCompletion}
					{@const done = step.completed}
					{@const copy = STEP_COPY[step.id]}
					<li>
						<button
							type="button"
							class="flex w-full flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 text-center transition-colors lg:flex-row lg:gap-3.5 lg:px-3.5 lg:py-3 lg:text-left
								{isCurrent ? 'bg-ecohubs-ivory' : i <= frontierIndex ? 'hover:bg-ecohubs-ivory/60' : ''}
								disabled:cursor-not-allowed"
							aria-current={isCurrent ? 'step' : undefined}
							onclick={() => {
								showCompletion = false;
								goToStep(i);
							}}
							disabled={i > frontierIndex}
						>
							<span
								class="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold
									{done
									? 'bg-ecohubs-dark text-white'
									: isCurrent
										? 'border-2 border-ecohubs-dark bg-white text-ecohubs-dark'
										: 'border border-stone-300 bg-white text-stone-600'}"
							>
								{#if done}
									<Icon icon="tabler:check" class="h-4 w-4" />
									<span class="sr-only">Done:</span>
								{:else}
									{i + 1}
								{/if}
							</span>
							<span class="text-xs font-medium text-stone-800 lg:hidden">
								{step.shortTitle ?? copy?.listTitle ?? step.title}
							</span>
							<span class="hidden min-w-0 flex-col gap-0.5 lg:flex">
								<span class="text-[15px] font-semibold text-ecohubs-text"
									>{copy?.listTitle ?? step.title}</span
								>
								{#if copy?.note}
									<span class="text-[13px] text-stone-600">{copy.note}</span>
								{/if}
							</span>
						</button>
					</li>
				{/each}
			</ol>

			<section class="card min-w-0 flex-1 rounded-3xl p-6 sm:p-8">
				{#if showCompletion}
					<OnboardingComplete onEnter={handleComplete} />
				{:else if currentStep}
					{#key currentStep.id}
						<div in:fade={{ duration: 150 }}>
							<p class="kicker text-emerald-700">
								Step {currentStepIndex + 1} of {steps.length}{currentOptional ? ' · optional' : ''}
							</p>
							<h2 class="mt-2 font-serif text-[1.75rem] leading-tight font-medium">
								{currentCopy?.title ?? currentStep.title}
							</h2>
							{#if currentCopy?.intro}
								<p class="mt-2.5 max-w-[560px] text-[15.5px] leading-relaxed text-stone-600">
									{currentCopy.intro}
								</p>
							{/if}

							<div class="mt-6">
								{#if currentStep.id === 'manifesto'}
									{@const signed = currentStep.subSteps?.[0]?.completed ?? false}
									<OnboardingManifesto {signed} onSigned={() => markManifestoSubstepDone()} />
								{:else if currentStep.id === 'profile'}
									<OnboardingProfileFields
										bind:this={profileFields}
										onSaved={() => markProfileSubstepDone()}
									/>
								{:else if currentStep.subSteps}
									<ol class="space-y-3">
										{#each currentStep.subSteps as sub, i (sub.id)}
											{@const enabled = isSubStepEnabled(currentStep, i)}
											{@const btn = getActionButton(sub)}
											{@const subCopy = SUBSTEP_COPY[sub.id]}
											<li
												class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border px-4 py-4 sm:px-5
													{sub.completed
													? 'border-emerald-200 bg-emerald-50/60'
													: enabled
														? 'border-stone-200 bg-white'
														: 'border-stone-200 bg-stone-50'}"
											>
												<div class="flex min-w-0 flex-1 basis-60 items-start gap-3">
													<span
														class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold
															{sub.completed
															? 'bg-ecohubs-dark text-white'
															: enabled
																? 'bg-ecohubs-ivory text-ecohubs-dark'
																: 'bg-stone-100 text-stone-500'}"
													>
														{#if sub.completed}
															<Icon icon="tabler:check" class="h-4 w-4" />
														{:else if enabled}
															{i + 1}
														{:else}
															<Icon icon="tabler:lock" class="h-3.5 w-3.5" />
														{/if}
													</span>
													<span class="flex min-w-0 flex-col gap-0.5">
														<span
															class="text-[15.5px] font-semibold {enabled || sub.completed
																? 'text-ecohubs-text'
																: 'text-stone-500'}">{subCopy?.title ?? sub.title}</span
														>
														<span class="text-[13.5px] leading-snug text-stone-600">
															{sub.completed
																? 'Done'
																: enabled
																	? (subCopy?.note ?? 'Ready')
																	: 'Finish the task above first.'}
														</span>
													</span>
												</div>

												{#if !sub.completed && btn && enabled}
													<div class="flex shrink-0 flex-wrap items-center gap-2">
														<button
															type="button"
															onclick={() => handleSubAction(currentStep.id, sub)}
															class={btn.type === 'none' ? 'btn-secondary' : 'btn-primary'}
														>
															{subCopy?.action ?? btn.label}
														</button>
														{#if sub.optional}
															<button
																type="button"
																onclick={() => handleSubSkip(currentStep.id, sub)}
																class="btn-secondary"
															>
																Skip
															</button>
														{/if}
													</div>
												{:else if sub.completed && btn?.type === 'url'}
													<!-- External links can be reopened after they are done. -->
													<button
														type="button"
														onclick={() => handleSubAction(currentStep.id, sub)}
														class="btn-secondary shrink-0"
													>
														Open again
													</button>
												{/if}
											</li>
										{/each}
									</ol>
								{/if}

								{#if currentStep.id === 'discord' && discordNotice}
									<p
										role="alert"
										class="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
									>
										<Icon icon="tabler:alert-circle" class="mt-0.5 h-4 w-4 shrink-0" />
										<span>{discordNotice}</span>
									</p>
								{/if}

								{#if currentStep.id === 'puckstack'}
									<div class="mt-6"><PuckstackIllustration /></div>
								{:else if currentStep.id === 'discord'}
									<div class="mt-6"><DiscordIllustration /></div>
								{/if}
							</div>
						</div>
					{/key}

					<!-- Moving on. The profile step saves on "Save and continue"; every
					     other step waits until its tasks are done. -->
					<div class="mt-8 flex flex-wrap items-center gap-3">
						{#if allDone}
							<button
								type="button"
								onclick={handleFinishSetup}
								class="btn-primary px-6 py-3 text-[15px]"
							>
								Finish
							</button>
						{:else if currentStep.id === 'profile'}
							<button
								type="button"
								onclick={goNext}
								disabled={!canGoNext}
								class="btn-primary px-6 py-3 text-[15px]"
							>
								{#if isSavingProfile}
									<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
									Saving…
								{:else}
									Save and continue
								{/if}
							</button>
							<button
								type="button"
								onclick={skipProfile}
								disabled={isSavingProfile}
								class="btn-secondary px-6 py-3 text-[15px]"
							>
								Skip for now
							</button>
						{:else}
							<button
								type="button"
								onclick={goNext}
								disabled={!canGoNext}
								class="btn-primary px-6 py-3 text-[15px]"
							>
								{isLastStep ? 'Finish' : 'Continue'}
							</button>
							{#if !canGoNext && !currentStep.completed}
								<p class="text-sm text-stone-500">{blockedHint}</p>
							{/if}
						{/if}
					</div>

					{#if completeError}
						<p
							role="alert"
							class="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
						>
							<Icon icon="tabler:alert-circle" class="mt-0.5 h-4 w-4 shrink-0" />
							<span>{completeError}</span>
						</p>
					{/if}

					{#if canGoBack}
						<button
							type="button"
							onclick={goBack}
							class="mt-4 inline-flex min-h-10 items-center text-sm text-stone-600 underline underline-offset-2 hover:text-ecohubs-dark"
						>
							Back a step
						</button>
					{/if}
				{/if}
			</section>
		</div>
	</div>
</StandaloneFrame>

<!-- Puckstack sign-up opens in a dialog over the wizard. -->
{#if activeApp}
	<OnboardingAppFrame component={activeApp.component} title={activeApp.title} onClose={closeApp} />
{/if}
