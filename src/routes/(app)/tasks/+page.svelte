<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
	import TaskCardLink from '$lib/components/tasks/TaskCardLink.svelte';
	import GroupCardView from '$lib/components/tasks/GroupCardView.svelte';
	import MonthBoard from '$lib/components/tasks/MonthBoard.svelte';
	import HowTasksWork from '$lib/components/tasks/HowTasksWork.svelte';
	import TaskTag from '$lib/components/tasks/TaskTag.svelte';
	import { isGroupCard, type TaskCard } from '$lib/tasks/view';
	import { boostChip, overdueBy, shortName, timeLeft } from '$lib/tasks/words';

	let { data } = $props();

	type TabId = 'for' | 'mine' | 'review' | 'done';

	const now = $derived(new Date(data.now));
	const trial = $derived(data.viewer.role === 'trial');

	const tabs = $derived(
		(
			[
				{ id: 'for', label: 'For you', count: data.list.forYou.length },
				// A trial member sees Mine once they have taken something.
				{
					id: 'mine',
					label: 'Mine',
					count: data.list.mine.length,
					hide: trial && data.list.mine.length === 0
				},
				{
					id: 'review',
					label: 'To review',
					count: data.list.toReview.length,
					hide: !data.canReview
				},
				{ id: 'done', label: 'Done', count: data.list.done.length }
			] as { id: TabId; label: string; count: number; hide?: boolean }[]
		).filter((t) => !t.hide)
	);

	// "See your tasks" links here with ?tab=mine.
	const TAB_IDS: TabId[] = ['for', 'mine', 'review', 'done'];
	// Follows the URL (also when only ?tab= changes); a click overrides it.
	let picked = $derived.by<TabId>(() => {
		const asked = page.url.searchParams.get('tab');
		return TAB_IDS.includes(asked as TabId) ? (asked as TabId) : 'for';
	});
	const tab = $derived(tabs.some((t) => t.id === picked) ? picked : 'for');

	const EMPTY: Record<TabId, [string, string]> = {
		for: [
			'Nothing is free for you right now.',
			'New tasks show up here, and on your Home page when they need you.'
		],
		mine: ["You're not on any task.", 'Pick one from For you when you have some time.'],
		review: ['Nothing is waiting for a check.', 'Thanks for keeping up.'],
		done: [
			'No finished tasks yet.',
			'Tasks show up here once someone checks them and says they look good.'
		]
	};

	const items = $derived(
		tab === 'for'
			? data.list.forYou
			: tab === 'mine'
				? data.list.mine
				: tab === 'review'
					? data.list.toReview
					: data.list.done
	);

	function onItLine(t: TaskCard): string {
		const who = t.assignee ? shortName(t.assignee.name) : 'Someone';
		if (t.state === 'in_review') return `${who} · waiting for a check`;
		if (t.state === 'changes_requested') return `${who} · needs a few changes`;
		return `${who} · ${timeLeft(t.dueAt, now).toLowerCase()}`;
	}

	const nextMonth = $derived.by(() => {
		const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
		return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
	});
</script>

<svelte:head><title>Tasks · ecohubsOS</title></svelte:head>

<div class="flex max-w-[1180px] flex-wrap items-start gap-10">
	<div class="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
		<PageHeader
			kicker="Tasks"
			title="Work that needs a pair of hands"
			intro="Members post what EcoHubs needs done. Take one, do it, show what you did, and you earn ECO and XP."
		>
			{#snippet actions()}
				{#if data.viewer.canCreate}
					<a class="btn-primary" href={resolve('/(app)/tasks/new')}>
						<svg
							width="16"
							height="16"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg
						>
						New task
					</a>
				{:else if trial}
					<p class="max-w-[300px] text-sm leading-normal text-stone-600">
						Posting a task opens once you're a member. Until then you can take any task marked for
						everyone.
					</p>
				{/if}
			{/snippet}
		</PageHeader>

		<HowTasksWork />

		<div class="flex flex-col gap-2.5">
			<!-- One row that scrolls sideways on a phone, as in the design. -->
			<div
				role="group"
				aria-label="Which tasks"
				class="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
			>
				{#each tabs as t (t.id)}
					<button
						type="button"
						aria-pressed={t.id === tab}
						onclick={() => (picked = t.id)}
						class="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium {t.id ===
						tab
							? 'border-ecohubs-dark bg-ecohubs-dark text-white'
							: 'border-stone-300 bg-white text-stone-800 hover:border-ecohubs-dark'}"
					>
						{t.label}<span class="font-mono text-[11px] opacity-75">{t.count}</span>
					</button>
				{/each}
			</div>
			<p class="text-[13.5px] text-ecohubs-muted">
				Every task pays ECO and XP. You can give ECO to others; XP raises your level.
			</p>
		</div>

		{#if items.length === 0}
			<div class="card px-7 py-8">
				<p class="story text-[19px]">{EMPTY[tab][0]}</p>
				<p class="mt-1.5 text-[14.5px] text-stone-600">{EMPTY[tab][1]}</p>
			</div>
		{:else}
			<div class="flex flex-col gap-3">
				{#each items as item (item.id)}
					{#if isGroupCard(item)}
						<GroupCardView group={item} viewerId={data.viewer.id} {now} />
					{:else}
						<TaskCardLink task={item} viewerId={data.viewer.id} {now} view={tab} />
					{/if}
				{/each}
			</div>
		{/if}

		{#if tab === 'for' && data.list.runningLate.length > 0}
			<section aria-labelledby="running-late" class="mt-4 flex flex-col gap-2.5">
				<h2 id="running-late" class="font-serif text-[21px] font-medium">Running late</h2>
				<p class="text-[14.5px] text-stone-600">
					{trial
						? "These are past their due date. Once you're a Member you can offer to finish one, and one finished task makes you a Member."
						: 'These are past their due date. If you have the time, you can offer to finish one.'}
				</p>
				{#each data.list.runningLate as t (t.id)}
					<a
						href={resolve('/(app)/tasks/[id]', { id: t.id })}
						class="card flex flex-wrap justify-between gap-x-6 gap-y-3 px-[22px] py-[18px] text-ecohubs-text hover:border-emerald-300"
					>
						<div class="min-w-0">
							<div class="mb-1.5 flex flex-wrap items-center gap-2">
								<TaskTag tag={{ label: overdueBy(t.dueAt, now), tone: 'amber' }} />
								<span class="text-[13px] text-stone-600"
									>{t.assignee ? shortName(t.assignee.name) : 'Someone'} is on it</span
								>
								{#if t.boostEco > 0}
									<span class="font-mono text-[12.5px] text-amber-800"
										>{boostChip(t.boostEco, t.boosterCount)}</span
									>
								{/if}
							</div>
							<p class="font-serif text-lg font-medium">{t.title}</p>
						</div>
						<span class="self-center text-sm font-medium text-ecohubs-dark"
							>{t.actions.includes('request_takeover')
								? 'Can I take over? →'
								: 'See the task →'}</span
						>
					</a>
				{/each}
			</section>
		{/if}

		{#if tab === 'for' && data.list.someoneOn.length > 0}
			<section aria-labelledby="someone-on-it" class="mt-4">
				<h2 id="someone-on-it" class="mb-2.5 font-serif text-[21px] font-medium">
					Someone is on it
				</h2>
				<ul class="card">
					{#each data.list.someoneOn as t (t.id)}
						<li class="border-b border-stone-100 last:border-b-0">
							<a
								href={resolve('/(app)/tasks/[id]', { id: t.id })}
								class="flex flex-wrap justify-between gap-x-4 gap-y-1.5 px-[22px] py-3.5 text-ecohubs-text hover:text-ecohubs-dark"
							>
								<span class="text-[15px] font-medium">{t.title}</span>
								<span class="text-[13.5px] text-stone-600">{onItLine(t)}</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>

	<aside class="flex max-w-[340px] min-w-0 flex-[1_1_280px] flex-col gap-5">
		<MonthBoard
			top={data.board.top}
			self={data.board.self}
			month={data.board.month}
			viewerId={data.viewer.id}
			{nextMonth}
		/>
	</aside>
</div>
