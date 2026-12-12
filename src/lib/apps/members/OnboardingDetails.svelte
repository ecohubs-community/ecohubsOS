<script lang="ts">
	import Icon from '@iconify/svelte';
	import {
		createDefaultSteps,
		completionRequiredSubstepIds,
		COMPLETION_OPTIONAL_SUBSTEP_IDS,
		type OnboardingProgress
	} from '$lib/onboarding/stepManager';

	/**
	 * One member's onboarding checklist, shown inside the member drawer on the
	 * Members page. It used to be a modal of its own; the drawer now holds it.
	 */
	const optionalIds = new Set<string>(COMPLETION_OPTIONAL_SUBSTEP_IDS);

	let { onboardingProgress, introWatchedAt } = $props<{
		/** The raw JSON progress record from /api/admin/members. */
		onboardingProgress: string | null | undefined;
		introWatchedAt: string | null | undefined;
	}>();

	// Parsed progress record: { substepId: ISO timestamp }
	const progress = $derived.by<OnboardingProgress>(() => {
		if (!onboardingProgress) return {};
		try {
			const parsed = JSON.parse(onboardingProgress);
			return parsed && typeof parsed === 'object' ? (parsed as OnboardingProgress) : {};
		} catch (e) {
			console.error('Failed to parse onboarding progress:', e);
			return {};
		}
	});

	interface DetailSub {
		id: string;
		title: string;
		completedAt: Date | null;
		done: boolean;
		optional: boolean;
	}
	interface DetailStep {
		id: string;
		title: string;
		subs: DetailSub[];
		done: boolean;
	}

	// Build the CURRENT required flow and overlay the member's progress onto
	// it, so we surface steps that are necessary now but not yet passed.
	const stepGroups = $derived.by<DetailStep[]>(() =>
		createDefaultSteps().map((step) => {
			const subs: DetailSub[] = (step.subSteps ?? []).map((sub) => {
				const ts = progress[sub.id];
				return {
					id: sub.id,
					title: sub.title,
					completedAt: ts ? new Date(ts) : null,
					done: !!ts,
					optional: optionalIds.has(sub.id)
				};
			});
			return {
				id: step.id,
				title: step.title,
				subs,
				// A step counts as done when every blocking substep is done.
				done: subs.length > 0 && subs.every((s) => s.done || s.optional)
			};
		})
	);

	const pending = $derived(completionRequiredSubstepIds().filter((id) => !progress[id]));
	const allComplete = $derived(pending.length === 0);

	// Substeps the member completed that are no longer part of the current
	// flow (e.g. retired steps) — shown for transparency.
	// Compared against every current substep, optional ones included: checking
	// only the required ids listed an optional step twice, once in its group
	// and once here as "older flow".
	const legacyDone = $derived.by(() => {
		const current = new Set(stepGroups.flatMap((g) => g.subs.map((s) => s.id)));
		return Object.keys(progress)
			.filter((id) => progress[id] && !current.has(id))
			.map((id) => ({ id, completedAt: new Date(progress[id]) }))
			.sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime());
	});

	function formatDate(date: Date | null) {
		if (!date) return '';
		return date.toLocaleString(undefined, {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}
</script>

<div class="space-y-4">
	{#if allComplete}
		<p class="flex items-center gap-2 text-sm text-ecohubs-dark">
			<Icon icon="tabler:circle-check" class="h-4 w-4 shrink-0" />
			Every step that is required now is done.
		</p>
	{:else}
		<p class="flex items-center gap-2 text-sm text-amber-900">
			<Icon icon="tabler:clock" class="h-4 w-4 shrink-0" />
			{pending.length} required step{pending.length === 1 ? '' : 's'} still open.
		</p>
	{/if}

	<ul class="space-y-3">
		{#each stepGroups as group (group.id)}
			<li>
				<p class="flex items-center gap-2.5 text-sm font-medium text-ecohubs-text">
					<span
						class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md {group.done
							? 'bg-ecohubs-dark text-white'
							: 'border-[1.5px] border-stone-400'}"
						aria-hidden="true"
					>
						{#if group.done}<Icon icon="tabler:check" class="h-3.5 w-3.5" />{/if}
					</span>
					{group.title}
					<span class="sr-only">{group.done ? '(done)' : '(not done)'}</span>
				</p>
				{#if group.subs.length > 1 || !group.done}
					<ul class="mt-1.5 ml-[30px] space-y-1">
						{#each group.subs as sub (sub.id)}
							<li class="flex flex-wrap items-baseline gap-x-2 text-[13px] text-stone-600">
								<span class="flex-1">{sub.title}</span>
								{#if sub.done}
									<span class="font-mono text-[11px] text-stone-500"
										>{formatDate(sub.completedAt)}</span
									>
								{:else if sub.optional}
									<span class="tag bg-stone-200 text-stone-700">Optional</span>
								{:else}
									<span class="tag bg-amber-100 text-amber-900">Not done</span>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</li>
		{/each}
		<li>
			<p class="flex items-center gap-2.5 text-sm font-medium text-ecohubs-text">
				<span
					class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md {introWatchedAt
						? 'bg-ecohubs-dark text-white'
						: 'border-[1.5px] border-stone-400'}"
					aria-hidden="true"
				>
					{#if introWatchedAt}<Icon icon="tabler:check" class="h-3.5 w-3.5" />{/if}
				</span>
				Watched the welcome video
				<span class="sr-only">{introWatchedAt ? '(done)' : '(not done)'}</span>
			</p>
			{#if introWatchedAt}
				<p class="mt-1 ml-[30px] font-mono text-[11px] text-stone-500">
					{formatDate(new Date(introWatchedAt))}
				</p>
			{/if}
		</li>
	</ul>

	<!-- Steps completed under an older flow, no longer required -->
	{#if legacyDone.length > 0}
		<div class="rounded-xl bg-stone-50 px-3 py-2.5">
			<p class="kicker mb-1.5">Done under an older flow</p>
			<ul class="space-y-1">
				{#each legacyDone as item (item.id)}
					<li class="flex items-baseline gap-2 text-[13px] text-stone-600">
						<span class="flex-1 font-mono text-[12px]">{item.id}</span>
						<span class="font-mono text-[11px] text-stone-500">{formatDate(item.completedAt)}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>
