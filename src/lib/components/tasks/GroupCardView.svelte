<!-- A task with steps, in For you: its progress, what it pays in all, and each step. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import TaskTag from './TaskTag.svelte';
	import { getSize } from '$lib/tasks/sizes';
	import { xpFromEco } from '$lib/policy';
	import { cardTag, shortName } from '$lib/tasks/words';
	import type { GroupCard } from '$lib/tasks/view';

	let { group, viewerId, now }: { group: GroupCard; viewerId: string; now: Date } = $props();

	const done = $derived(group.steps.filter((s) => s.state === 'done').length);
	const total = $derived(group.steps.reduce((sum, s) => sum + s.rewardEco, 0));
	const xpTitle = $derived(
		`${xpFromEco(total)} XP for all steps` +
			(group.bonusEco > 0 ? `, plus ${xpFromEco(group.bonusEco)} XP when the last one is done` : '')
	);
	const first = $derived(group.steps.find((s) => s.actions.includes('take')) ?? group.steps[0]);
</script>

<article class="card flex flex-col gap-3.5 px-[22px] py-5">
	<div class="flex flex-wrap justify-between gap-x-6 gap-y-3">
		<div class="min-w-0">
			<p class="mb-2 font-mono text-[11px] tracking-[0.12em] text-stone-600 uppercase">
				Task with {group.steps.length} steps · {done} of {group.steps.length} done
			</p>
			<a
				href={resolve('/(app)/tasks/[id]', { id: first.id })}
				class="font-serif text-[19px] leading-snug font-medium text-ecohubs-text hover:text-ecohubs-dark"
				>{group.title}</a
			>
			<div
				class="mt-2.5 h-1.5 w-[220px] max-w-full overflow-hidden rounded-full bg-stone-200"
				role="progressbar"
				aria-label="Steps done"
				aria-valuemin={0}
				aria-valuemax={group.steps.length}
				aria-valuenow={done}
			>
				<div
					class="h-full rounded-full bg-ecohubs-primary"
					style:width="{(done / group.steps.length) * 100}%"
				></div>
			</div>
		</div>
		<span
			title={xpTitle}
			class="self-start rounded-full bg-ecohubs-ivory px-3 py-1.5 font-mono text-[12.5px] text-ecohubs-dark"
			>+{total} ECO{group.bonusEco > 0 ? ` · +${group.bonusEco} when all are done` : ''}</span
		>
	</div>
	<ol class="border-t border-stone-100">
		{#each group.steps as step (step.id)}
			{@const tag = cardTag({ ...step, assigneeId: step.assignee?.id ?? null }, viewerId, now)}
			<li>
				<a
					href={resolve('/(app)/tasks/[id]', { id: step.id })}
					class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-stone-100 py-3 text-ecohubs-text last:border-b-0 hover:text-ecohubs-dark"
				>
					<span class="w-[18px] font-mono text-xs text-ecohubs-muted"
						>{(step.stepIndex ?? 0) + 1}</span
					>
					<span
						class="flex-[1_1_220px] text-[15px] {step.state === 'done'
							? 'text-ecohubs-muted line-through'
							: tag.tone === 'dark'
								? 'font-medium'
								: 'text-stone-600'}">{step.title}</span
					>
					<TaskTag {tag} />
					<span class="flex w-[140px] flex-col gap-0.5">
						{#if step.assignee && step.state !== 'open'}
							<span class="text-[13px] text-stone-600">{shortName(step.assignee.name)}</span>
						{:else}
							<span class="font-mono text-[12.5px] text-ecohubs-dark"
								>{getSize(step.size).label} · +{step.rewardEco} ECO</span
							>
						{/if}
						{#if step.boostEco > 0 && step.state !== 'done'}
							<span class="font-mono text-[12.5px] text-amber-800">+{step.boostEco} boosted</span>
						{/if}
					</span>
				</a>
			</li>
		{/each}
	</ol>
</article>
