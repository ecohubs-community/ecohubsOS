<script lang="ts">
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { afterNavigate, invalidateAll } from '$app/navigation';
	import ActionBox from '$lib/components/tasks/ActionBox.svelte';
	import SubmitForm from '$lib/components/tasks/SubmitForm.svelte';
	import TaskTag from '$lib/components/tasks/TaskTag.svelte';
	import MarkdownView from '$lib/apps/voting/MarkdownView.svelte';
	import { renderMarkdown } from '$lib/markdown';
	import Avatar from '$lib/components/members/Avatar.svelte';
	import ThanksForm from '$lib/components/thanks/ThanksForm.svelte';
	import { badges } from '$lib/badges.svelte';
	import { toast } from '$lib/toast.svelte';
	import { initials } from '$lib/members';
	import { POLICY, xpFromEco } from '$lib/policy';
	import { getSize } from '$lib/tasks/sizes';
	import { onTimeExtra } from '$lib/tasks/payout';
	import { situationFor } from '$lib/tasks/situation';
	import { LIMITS } from '$lib/tasks/validation';
	import {
		AUDIENCE_SENTENCE,
		boostedBy,
		cardTag,
		longDate,
		shortDate,
		shortName,
		rewardChip
	} from '$lib/tasks/words';
	import type { TaskAction } from '$lib/tasks/actions';

	let { data } = $props();

	const task = $derived(data.task);
	const now = $derived(new Date(data.now));
	const situation = $derived(situationFor(task, data.viewer, now));
	const proof = $derived(task.proofs.at(-1) ?? null);
	// Who sent the work shown: after a hand-over or release that is not the
	// current assignee.
	const doer = $derived(proof?.submittedBy ? shortName(proof.submittedBy.name) : 'Someone');
	const earlier = $derived(task.proofs.slice(0, -1));
	const stepLabel = $derived(
		task.group && task.stepIndex !== null
			? `Step ${task.stepIndex + 1} of ${task.group.steps.length}`
			: null
	);

	/** " · Boosted by Ana P. and Tomás L., 25 ECO each", after who can work on it. */
	const boostLine = $derived.by(() => {
		if (task.boosters.length === 0) return '';
		const { who, amount } = boostedBy(
			task.boosters.map((b) => ({ name: shortName(b.person.name), eco: b.eco }))
		);
		return ` · Boosted by ${who}${amount}`;
	});

	let busy = $state(false);
	let thanking = $state(false);
	let submitting = $state(false);
	let comment = $state('');
	let commentError = $state('');
	// The form shows only while sending in is still allowed (another action,
	// or a refresh, may have taken it away).
	const formOpen = $derived(submitting && task.actions.includes('submit'));

	// Following a step link reuses this page: start the next task clean.
	afterNavigate(({ from, to }) => {
		if (from?.params?.id === to?.params?.id) return;
		submitting = false;
		thanking = false;
		comment = '';
		commentError = '';
	});

	const SLUG: Partial<Record<TaskAction, string>> = {
		take: 'take',
		give_back: 'give-back',
		request_takeover: 'request-takeover',
		keep: 'keep',
		hand_over: 'hand-over',
		approve: 'approve',
		request_changes: 'request-changes',
		approve_anyway: 'approve-anyway',
		release: 'release',
		cancel: 'cancel',
		reopen: 'reopen',
		archive: 'archive',
		boost: 'boost'
	};

	const DONE: Partial<Record<TaskAction, string>> = {
		take: `It's yours. You have ${POLICY.tasks.daysToFinish} days.`,
		give_back: 'Back on the list.',
		request_takeover: 'Asked. You hear back within a day.',
		keep: `Kept for ${POLICY.tasks.keepDays} more days.`,
		hand_over: 'Handed over.',
		approve: 'Approved, and paid.',
		request_changes: 'Sent. They have a week for the changes.',
		approve_anyway: 'Approved, and paid.',
		release: 'Back on the list.',
		cancel: 'Cancelled.',
		reopen: 'Reopened.',
		archive: 'Archived.',
		boost: 'Boosted. Whoever finishes it gets your ECO.'
	};

	async function post(path: string, body: unknown) {
		const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/${path}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body ?? {})
		});
		const json = await res.json().catch(() => ({}));
		return {
			res,
			json: json as { message?: string; fields?: Record<string, string>; dropped?: boolean }
		};
	}

	async function refresh() {
		await invalidateAll();
		badges.refresh();
	}

	async function run(action: TaskAction, body?: Record<string, string | number>): Promise<boolean> {
		if (action === 'submit') {
			submitting = true;
			await tick();
			document
				.getElementById('submit-work')
				?.scrollIntoView({ behavior: 'smooth', block: 'start' });
			return true;
		}
		if (action === 'thank') {
			thanking = true;
			return true;
		}
		const slug = SLUG[action];
		if (!slug) return false;
		busy = true;
		try {
			const { res, json } = await post(slug, body);
			if (!res.ok) {
				toast.error(json.message ?? 'That did not work. Try again.');
				if (res.status === 409) await refresh();
				return false;
			}
			submitting = false;
			toast.success(
				json.dropped
					? 'The person who asked is no longer a member, so it stays with you.'
					: (DONE[action] ?? 'Done.')
			);
			await refresh();
			return true;
		} catch {
			toast.error(
				action === 'boost'
					? "We couldn't reach EcoHubs. Press Boost again: your ECO is only taken once."
					: 'That did not go through. Check your connection and try again.'
			);
			return false;
		} finally {
			busy = false;
		}
	}

	async function send(proof: { bodyMd: string; links: string[]; images: string[] }) {
		busy = true;
		try {
			const { res, json } = await post('submit', proof);
			if (!res.ok) {
				toast.error(json.message ?? 'That did not work. Try again.');
				if (res.status === 409) {
					submitting = false;
					await refresh();
				}
				return json.fields ?? { bodyMd: json.message ?? '' };
			}
			submitting = false;
			toast.success('Sent. Someone checks it soon.');
			await refresh();
			return null;
		} catch {
			toast.error('That did not go through. Check your connection and try again.');
			return {};
		} finally {
			busy = false;
		}
	}

	async function addComment(e: SubmitEvent) {
		e.preventDefault();
		if (!comment.trim()) {
			commentError = 'Write something first.';
			return;
		}
		busy = true;
		try {
			const { res, json } = await post('comments', { body: comment });
			if (!res.ok) {
				commentError = json.message ?? 'That did not work. Try again.';
				return;
			}
			comment = '';
			commentError = '';
			await invalidateAll();
		} catch {
			commentError = 'That did not go through. Check your connection and try again.';
		} finally {
			busy = false;
		}
	}

	const submitNote = $derived.by(() => {
		const check = `Someone at Level ${POLICY.levels.review} or a steward checks it, usually within ${POLICY.tasks.reviewUrgentDays} days.`;
		const onTime =
			task.state === 'taken' &&
			!task.wentOverdue &&
			task.submittedAt === null &&
			task.dueAt &&
			now <= new Date(task.dueAt);
		if (onTime)
			return `You're on time, so this pays ${onTimeExtra(task.rewardEco)} ECO more. ${check}`;
		if (task.bonusEarned)
			return `You finished on time the first time, so the extra ${onTimeExtra(task.rewardEco)} ECO stays yours. ${check}`;
		return check;
	});

	const imageUrl = (name: string) =>
		`/api/tasks/${encodeURIComponent(task.id)}/images/${encodeURIComponent(name)}`;
</script>

<svelte:head><title>{task.title} · Tasks · ecohubsOS</title></svelte:head>

<nav aria-label="Breadcrumb" class="mb-5 text-sm text-stone-600">
	<a href={resolve('/(app)/tasks')} class="hover:text-ecohubs-dark"
		><span class="sm:hidden">← </span>Tasks</a
	>
	<span class="hidden sm:inline"> / {task.group ? task.group.title : task.title}</span>
</nav>

<div
	class="grid max-w-[1180px] gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_340px] {formOpen
		? 'pb-36 sm:pb-0'
		: ''}"
>
	<header class="min-w-0 lg:col-start-1">
		<div class="mb-3.5 flex flex-wrap items-center gap-2">
			<TaskTag
				tag={cardTag({ ...task, assigneeId: task.assignee?.id ?? null }, data.viewer.id, now)}
			/>
			{#if stepLabel}
				<span class="tag border border-stone-300 text-stone-700">{stepLabel}</span>
			{/if}
			<span
				title="{xpFromEco(task.rewardEco)} XP"
				class="rounded-full bg-ecohubs-ivory px-[11px] py-[5px] font-mono text-[12.5px] text-ecohubs-dark"
				>{rewardChip(getSize(task.size).label, task.rewardEco)}</span
			>
			{#if task.boostEco > 0}
				<span class="font-mono text-[12.5px] text-amber-800">+{task.boostEco} boosted</span>
			{/if}
		</div>
		<h1 class="font-serif text-[28px] leading-tight font-medium tracking-tight sm:text-[38px]">
			{task.title}
		</h1>
		<p class="mt-2.5 text-[14.5px] text-stone-600">
			{task.creator ? `Posted by ${shortName(task.creator.name)}` : 'Posted'} on {shortDate(
				task.createdAt
			)} · {AUDIENCE_SENTENCE[task.whoCanTake]}{boostLine}
		</p>
	</header>

	<!-- On a phone the form takes the box's place while it is open, as in the design. -->
	<aside
		class="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start {formOpen
			? 'max-lg:hidden'
			: ''}"
	>
		{#key task.id}
			<ActionBox
				{situation}
				{task}
				{busy}
				steward={data.viewer.canManage}
				eco={data.giving.eco}
				onaction={run}
			/>
		{/key}

		{#if task.group}
			{@const g = task.group}
			{@const done = g.steps.filter((s) => s.state === 'done').length}
			<section class="card p-5" aria-labelledby="steps-title">
				<p id="steps-title" class="kicker mb-1">Part of</p>
				<p class="font-serif text-lg font-medium">{g.title}</p>
				<p class="mt-1 mb-3 text-[13px] text-stone-600">
					{done} of {g.steps.length} steps done{g.bonusEco > 0
						? ` · ${g.bonusEco} ECO more to share when all are done`
						: ''}
				</p>
				<ol class="flex flex-col gap-1">
					{#each g.steps as s (s.id)}
						{#if s.id === task.id}
							<li>
								<span
									aria-current="step"
									class="flex justify-between gap-2 rounded-xl bg-ecohubs-ivory px-3 py-2.5 text-[14.5px] font-semibold text-ecohubs-dark"
									><span>{s.stepIndex + 1}. {s.title}</span><span
										class="font-mono text-[11px] font-medium">This one</span
									></span
								>
							</li>
						{:else}
							<li>
								<a
									href={resolve('/(app)/tasks/[id]', { id: s.id })}
									class="flex justify-between gap-2 rounded-xl px-3 py-2.5 text-[14.5px] hover:bg-stone-50 {s.state ===
									'done'
										? 'text-ecohubs-muted'
										: 'text-stone-700'}"
								>
									<span class={s.state === 'done' ? 'line-through' : ''}
										>{s.stepIndex + 1}. {s.title}</span
									>
									{#if s.state === 'done'}
										<span class="tag bg-emerald-100 text-ecohubs-dark">Done</span>
									{:else if s.waitsFor.length > 0}
										<span class="tag border border-stone-300 text-stone-600">Waits</span>
									{:else if s.state === 'open'}
										<span class="tag bg-ecohubs-dark text-white">Free</span>
									{/if}
								</a>
							</li>
						{/if}
					{/each}
				</ol>
			</section>
		{/if}
	</aside>

	<article class="flex min-w-0 flex-col gap-8 lg:col-start-1">
		{#if formOpen}
			{#key task.id}
				<SubmitForm
					taskId={task.id}
					note={submitNote}
					{busy}
					onsend={send}
					oncancel={() => (submitting = false)}
				/>
			{/key}
		{/if}

		<section aria-labelledby="need">
			<h2 id="need" class="mb-2.5 font-serif text-[21px] font-medium">What needs doing</h2>
			<MarkdownView
				safeHtml={renderMarkdown(task.descriptionMd)}
				class="text-base leading-relaxed text-stone-800"
			/>
		</section>

		<section aria-labelledby="done-when" class="rounded-2xl bg-ecohubs-ivory px-5 py-[18px]">
			<h2
				id="done-when"
				class="mb-2 font-mono text-[11px] font-medium tracking-[0.18em] text-ecohubs-dark uppercase"
			>
				Done when
			</h2>
			<p class="text-base leading-relaxed whitespace-pre-line text-stone-800">{task.deliverable}</p>
		</section>

		{#if proof}
			<section aria-labelledby="work">
				<h2 id="work" class="mb-2.5 font-serif text-[21px] font-medium">
					What {proof.submittedBy?.id === data.viewer.id ? 'you' : doer} did
				</h2>
				<p class="-mt-1 mb-3 font-mono text-xs text-ecohubs-muted">
					Sent in {longDate(proof.createdAt)} · {proof.onTime ? 'on time' : 'late'}
				</p>
				<MarkdownView
					safeHtml={renderMarkdown(proof.bodyMd)}
					class="mb-3.5 text-base leading-relaxed text-stone-800"
				/>
				{#if proof.images.length > 0}
					<ul class="mb-3.5 flex flex-wrap gap-3">
						{#each proof.images as name, i (name)}
							<li>
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a photo served by the API, not a page -->
								<a href={imageUrl(name)} target="_blank" rel="noopener">
									<img
										src={imageUrl(name)}
										alt="Photo {i + 1} sent in by {doer}"
										loading="lazy"
										class="h-[140px] w-[200px] rounded-xl bg-stone-100 object-cover"
									/>
								</a>
							</li>
						{/each}
					</ul>
				{/if}
				{#if proof.links.length > 0}
					<ul class="flex flex-wrap gap-2">
						{#each proof.links as url (url)}
							<li>
								<!-- eslint-disable svelte/no-navigation-without-resolve -- a link the doer sent in, checked as http(s) on submit -->
								<a
									href={url}
									target="_blank"
									rel="noopener noreferrer nofollow"
									class="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-stone-300 px-3.5 text-sm text-stone-800 hover:border-ecohubs-dark"
								>
									<svg
										width="16"
										height="16"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										aria-hidden="true"
										><path
											d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"
										></path></svg
									>
									<span class="truncate">{url.replace(/^https?:\/\//, '')}</span>
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</li>
						{/each}
					</ul>
				{/if}
				{#if earlier.length > 0}
					<details class="mt-4 text-sm">
						<summary class="cursor-pointer text-stone-600">
							{earlier.length === 1 ? 'The earlier version' : `${earlier.length} earlier versions`}
						</summary>
						{#each earlier as p (p.id)}
							<div class="mt-3 border-l-2 border-stone-200 pl-3">
								<p class="mb-1 font-mono text-xs text-ecohubs-muted">
									Sent in {longDate(p.createdAt)}
								</p>
								<MarkdownView
									safeHtml={renderMarkdown(p.bodyMd)}
									class="text-[14.5px] text-stone-700"
								/>
							</div>
						{/each}
					</details>
				{/if}
			</section>
		{/if}

		{#if task.reviews.length > 0}
			<section aria-labelledby="checks">
				<h2 id="checks" class="mb-2.5 font-serif text-[21px] font-medium">Checks</h2>
				<ul class="flex flex-col gap-2.5">
					{#each task.reviews as r (r.id)}
						<li class="card px-[18px] py-4">
							<p class="mb-1.5 text-sm font-semibold">
								{r.reviewer ? shortName(r.reviewer.name) : 'Someone'}
								{r.decision === 'changes' ? 'asked for a few changes' : 'said it looks good'}
								<span class="font-normal text-ecohubs-muted">· {shortDate(r.createdAt)}</span>
							</p>
							{#if r.note}<p class="text-[15px] leading-relaxed whitespace-pre-line">
									{r.note}
								</p>{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section aria-labelledby="talk">
			<h2 id="talk" class="mb-2.5 font-serif text-[21px] font-medium">Comments</h2>
			{#if task.comments.length > 0}
				<ul class="mb-3.5 flex flex-col gap-3.5">
					{#each task.comments as c (c.id)}
						<li class="flex gap-3">
							<Avatar
								initials={initials(c.user?.name ?? '?')}
								src={c.user?.avatar ?? null}
								size="xs"
							/>
							<div class="min-w-0">
								<p class="text-sm">
									<strong class="font-semibold"
										>{c.user ? shortName(c.user.name) : 'Someone'}</strong
									>
									<span class="text-ecohubs-muted">· {shortDate(c.createdAt)}</span>
								</p>
								<MarkdownView
									safeHtml={renderMarkdown(c.bodyMd)}
									class="mt-0.5 text-[15px] leading-relaxed"
								/>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
			{#if task.actions.includes('comment')}
				<form class="flex flex-col gap-2" onsubmit={addComment}>
					<label for="comment" class="text-sm font-medium">Add a comment</label>
					<textarea
						id="comment"
						rows="3"
						class="field"
						placeholder="Ask a question or share a tip"
						maxlength={LIMITS.comment.max}
						aria-invalid={commentError ? true : undefined}
						aria-describedby={commentError ? 'comment-error' : undefined}
						bind:value={comment}
					></textarea>
					{#if commentError}<p id="comment-error" class="text-sm text-rose-700">
							{commentError}
						</p>{/if}
					<button type="submit" class="btn-secondary self-start" disabled={busy}
						>Post the comment</button
					>
				</form>
			{/if}
		</section>

		{#if task.history.length > 0}
			<section aria-labelledby="history">
				<h2
					id="history"
					class="mb-2.5 font-mono text-[11px] font-medium tracking-[0.18em] text-stone-600 uppercase"
				>
					History
				</h2>
				<ul class="flex flex-col gap-1.5 text-[13.5px] text-stone-600">
					{#each task.history as h (h.id)}
						<li>{shortDate(h.createdAt)} · {h.text}</li>
					{/each}
				</ul>
			</section>
		{/if}
	</article>
</div>

{#if thanking && task.assignee?.id}
	<ThanksForm
		to={{ id: task.assignee.id, name: task.assignee.name }}
		task={{ id: task.id, title: task.title }}
		giving={data.giving}
		onclose={() => (thanking = false)}
	/>
{/if}
