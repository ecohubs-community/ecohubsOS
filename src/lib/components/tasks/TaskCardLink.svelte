<!--
	One task in the list: its state, title, first line, who posted it and what it pays.
	`view` says which tab it is in, which decides the small print.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import TaskTag from './TaskTag.svelte';
	import { getSize } from '$lib/tasks/sizes';
	import { xpFromEco } from '$lib/policy';
	import { onTimeExtra, taskPayout } from '$lib/tasks/payout';
	import {
		ago,
		boostChip,
		cardTag,
		dayName,
		shortDate,
		shortName,
		thankedBy,
		timeLeft,
		rewardChip
	} from '$lib/tasks/words';
	import { POLICY } from '$lib/policy';
	import type { TaskCard } from '$lib/tasks/view';

	let {
		task,
		viewerId,
		now,
		view
	}: {
		task: TaskCard;
		viewerId: string;
		now: Date;
		view: 'for' | 'mine' | 'review' | 'done';
	} = $props();

	const tag = $derived(cardTag({ ...task, assigneeId: task.assignee?.id ?? null }, viewerId, now));
	const reward = $derived(rewardChip(getSize(task.size).label, task.rewardEco));
	const xp = $derived(`${xpFromEco(task.rewardEco)} XP`);

	/** On a finished task: what the boost added, and who said thanks. */
	const extras = $derived.by(() => {
		if (view !== 'done') return [];
		const out: string[] = [];
		if (task.boostEco > 0 && task.assignee) {
			const own = taskPayout({
				base: task.rewardEco,
				bonusEarned: task.bonusEarned,
				wentOverdue: task.wentOverdue
			}).taskEco;
			const source = task.boosterCount > 1 ? 'boosts' : 'a boost';
			out.push(
				`${shortName(task.assignee.name)} got ${own} ECO, and ${task.boostEco} more from ${source}.`
			);
		}
		if (task.thankedBy > 0) out.push(`${thankedBy(task.thankedBy)}.`);
		return out;
	});

	const when = $derived.by(() => {
		if (task.state === 'open') return `You would have ${POLICY.tasks.daysToFinish} days`;
		if (task.state === 'in_review' && task.submittedAt) return `Sent ${ago(task.submittedAt, now)}`;
		if (task.state === 'done') return '';
		const left = timeLeft(task.dueAt, now);
		const mine = task.assignee?.id === viewerId;
		if (mine && task.state === 'taken' && !task.wentOverdue && task.dueAt && left) {
			return `${left} · finish by ${dayName(task.dueAt, now)} for +${onTimeExtra(task.rewardEco)} ECO`;
		}
		return task.state === 'overdue' ? '' : left;
	});

	const by = $derived.by(() => {
		const poster = task.creator ? shortName(task.creator.name) : null;
		const doer = task.assignee ? shortName(task.assignee.name) : null;
		if (view === 'done') {
			const date = task.completedAt ? ` · ${shortDate(task.completedAt)}` : '';
			return doer ? `Done by ${doer}${date}` : `Done${date}`;
		}
		if (view === 'review' && doer)
			return poster ? `Done by ${doer} · posted by ${poster}` : `Done by ${doer}`;
		if (task.creator?.id === viewerId) return `Posted by you · ${ago(task.createdAt, now)}`;
		return poster
			? `Posted by ${poster} · ${ago(task.createdAt, now)}`
			: `Posted ${ago(task.createdAt, now)}`;
	});
</script>

<a
	href={resolve('/(app)/tasks/[id]', { id: task.id })}
	class="card flex flex-wrap justify-between gap-x-6 gap-y-3.5 px-[22px] py-5 text-ecohubs-text transition-colors hover:border-emerald-300"
>
	<div class="min-w-0 flex-[1_1_340px]">
		<div class="mb-2 flex flex-wrap items-center gap-2">
			<TaskTag {tag} />
			{#if task.groupTitle && task.stepIndex !== null}
				<span class="text-[13px] text-stone-600"
					>Step {task.stepIndex + 1} of {task.stepCount} · {task.groupTitle}</span
				>
			{:else if when}
				<span class="text-[13px] text-stone-600">{when}</span>
			{/if}
		</div>
		<p class="font-serif text-[19px] leading-snug font-medium">{task.title}</p>
		{#if task.firstLine}
			<p class="mt-1.5 text-[14.5px] leading-relaxed text-stone-600">{task.firstLine}</p>
		{/if}
		<p class="mt-2.5 text-[13px] text-ecohubs-muted">{by}</p>
		{#if extras.length > 0}
			<p class="mt-1 text-[13px] text-stone-600">{extras.join(' ')}</p>
		{/if}
	</div>
	<!-- Under the text on a phone, so it lines up with it there. -->
	<div class="flex flex-col items-start gap-1.5 sm:items-end">
		<span
			title={xp}
			class="rounded-full bg-ecohubs-ivory px-3 py-1.5 font-mono text-[12.5px] whitespace-nowrap text-ecohubs-dark"
			>{reward}</span
		>
		{#if task.boostEco > 0 && view !== 'done'}
			<span class="font-mono text-[12.5px] text-amber-800"
				>{boostChip(task.boostEco, task.boosterCount)}</span
			>
		{/if}
	</div>
</a>
