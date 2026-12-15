<!--
	Post a task, a task with steps, or edit one task. The same field rules as
	the server (`$lib/tasks/validation`) run before anything is sent, and the
	server's own field errors land on the same fields.
-->
<script lang="ts" module>
	import type { TaskSize } from '$lib/tasks/sizes';
	import type { TaskAudience } from '$lib/tasks/types';

	export interface TaskFormValues {
		title: string;
		descriptionMd: string;
		deliverable: string;
		size: TaskSize | null;
		whoCanTake: TaskAudience;
	}
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import Select, { type SelectOption } from '$lib/components/Select.svelte';
	import MarkdownField from '$lib/components/MarkdownField.svelte';
	import { POLICY, xpFromEco } from '$lib/policy';
	import { TASK_SIZES, getSize, formatReward } from '$lib/tasks/sizes';
	import { TASK_AUDIENCES } from '$lib/tasks/types';
	import { bonusShares, groupBonusFor, taskPayout } from '$lib/tasks/payout';
	import { LIMITS, validateGroupFields, validateTaskFields } from '$lib/tasks/validation';
	import { AUDIENCE_LABEL, AUDIENCE_LINE, joinAnd } from '$lib/tasks/words';
	import { blankStep, groupPayload, moveStep, removeStep, type StepDraft } from '$lib/tasks/draft';

	let {
		mode = 'new',
		initial,
		sizeLocked = false,
		canPostSteps = false,
		audienceCounts,
		cancelTaskId,
		onsave
	}: {
		mode?: 'new' | 'edit';
		initial?: TaskFormValues;
		/** In edit mode, once someone holds the task its size (and pay) is fixed. */
		sizeLocked?: boolean;
		canPostSteps?: boolean;
		/** How many people could take it today, for each audience. */
		audienceCounts: Record<TaskAudience, number>;
		/** Cancel goes back to this task (edit), else to the list. */
		cancelTaskId?: string;
		/** Sends the payload; resolves to field errors, or null when it went through. */
		onsave: (payload: Record<string, unknown>) => Promise<Record<string, string> | null>;
	} = $props();

	// The form owns its working copy; `initial` only seeds it.
	// svelte-ignore state_referenced_locally
	const seed = initial;
	let title = $state(seed?.title ?? '');
	let descriptionMd = $state(seed?.descriptionMd ?? '');
	let deliverable = $state(seed?.deliverable ?? '');
	let size = $state<TaskSize | null>(seed?.size ?? null);
	let whoCanTake = $state<TaskAudience>(seed?.whoCanTake ?? 'everyone');

	let withSteps = $state(false);
	let groupTitle = $state('');
	let steps = $state<StepDraft[]>([]);
	let openKey = $state<string | null>(null);
	let moreOpen = $state(false);
	let errors = $state<Record<string, string>>({});
	let sending = $state(false);
	let keySeq = 0;
	const nextKey = () => `s${++keySeq}`;

	const sizeOptions: SelectOption<TaskSize>[] = TASK_SIZES.map((s) => ({
		value: s.id,
		label: s.label,
		description: s.description,
		detail: formatReward(s.eco, s.xp)
	}));
	const audienceOptions: SelectOption<TaskAudience>[] = TASK_AUDIENCES.map((a) => ({
		value: a,
		label: AUDIENCE_LABEL[a],
		description: AUDIENCE_LINE[a]
	}));

	const audienceHint = $derived(
		`${AUDIENCE_LINE[whoCanTake]} ${audienceCounts[whoCanTake]} ${audienceCounts[whoCanTake] === 1 ? 'person' : 'people'} can take it today.`
	);

	function addFirstStep() {
		const first: StepDraft = { ...blankStep(nextKey()), title, descriptionMd, deliverable, size };
		const second = blankStep(nextKey());
		steps = [first, second];
		withSteps = true;
		openKey = second.key;
		errors = {};
	}

	function addStep() {
		if (steps.length >= POLICY.tasks.maxSteps) return;
		const s = blankStep(nextKey());
		steps.push(s);
		openKey = s.key;
	}

	function remove(i: number) {
		const left = removeStep(steps, i);
		if (left.length < POLICY.tasks.minSteps) {
			// Back to one task, with what the remaining step held.
			const only = left[0];
			title = only?.title ?? '';
			descriptionMd = only?.descriptionMd ?? '';
			deliverable = only?.deliverable ?? '';
			size = only?.size ?? null;
			withSteps = false;
			steps = [];
			openKey = null;
		} else {
			steps = left;
		}
		errors = {};
	}

	function toggleAfter(step: StepDraft, key: string) {
		step.startsAfter = step.startsAfter.includes(key)
			? step.startsAfter.filter((k) => k !== key)
			: [...step.startsAfter, key];
	}

	function stepSummary(s: StepDraft, i: number): string {
		const parts: string[] = [];
		if (s.size) parts.push(`${getSize(s.size).label} · ${getSize(s.size).eco} ECO`);
		const after = s.startsAfter
			.map((k) => steps.findIndex((x) => x.key === k) + 1)
			.sort((a, b) => a - b);
		parts.push(
			i === 0 || after.length === 0
				? 'can start at once'
				: `starts after step${after.length === 1 ? '' : 's'} ${joinAnd(after.map(String))}`
		);
		return parts.join(' · ');
	}

	function payload(): Record<string, unknown> {
		if (withSteps) return groupPayload(groupTitle, steps, whoCanTake);
		const fields: Record<string, unknown> = { title, descriptionMd, deliverable, whoCanTake, size };
		if (mode === 'edit' && sizeLocked) delete fields.size;
		return fields;
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const body = payload();
		const check = withSteps
			? validateGroupFields(body)
			: validateTaskFields(mode === 'edit' && sizeLocked ? { ...body, size: initial?.size } : body);
		errors = check.errors;
		if (!check.value) {
			openFirstError();
			return;
		}
		sending = true;
		try {
			const result = await onsave(body);
			if (result) {
				errors = result;
				openFirstError();
			}
		} finally {
			sending = false;
		}
	}

	function openFirstError() {
		const key = Object.keys(errors).find((k) => k.startsWith('steps.'));
		const i = key ? Number(key.split('.')[1]) : NaN;
		if (Number.isInteger(i) && steps[i]) openKey = steps[i].key;
	}

	// What it pays.
	const single = $derived(size ? { eco: getSize(size).eco, xp: getSize(size).xp } : null);
	const bases = $derived(steps.map((s) => (s.size ? getSize(s.size).eco : 0)));
	const allSized = $derived(withSteps && steps.every((s) => s.size));
	const bonus = $derived(allSized ? groupBonusFor(bases) : 0);
	const shares = $derived(allSized ? bonusShares(bonus, bases) : []);
	const sharesLine = $derived.by(() => {
		if (!allSized || bonus === 0) return '';
		// Steps that get the same share, in order of first appearance.
		const groups: { amount: number; nums: number[] }[] = [];
		shares.forEach((amount, i) => {
			const g = groups.find((x) => x.amount === amount);
			if (g) g.nums.push(i + 1);
			else groups.push({ amount, nums: [i + 1] });
		});
		const parts = groups.map(({ amount, nums }) =>
			nums.length === 1
				? `${amount} for step ${nums[0]}`
				: `${amount} each for steps ${joinAnd(nums.map(String))}`
		);
		return `The ${bonus} is split by what each step pays: ${joinAnd(parts)}. It is paid once the last step is approved.`;
	});

	const submitLabel = $derived(
		sending
			? mode === 'edit'
				? 'Saving…'
				: 'Posting…'
			: mode === 'edit'
				? 'Save changes'
				: withSteps
					? `Post the task and its ${steps.length} steps`
					: 'Post the task'
	);
</script>

{#snippet sizeField(
	value: TaskSize | null,
	set: (v: TaskSize) => void,
	error: string | undefined,
	locked: boolean
)}
	<Select
		options={sizeOptions}
		{value}
		label="Size"
		placeholder="Pick a size"
		hint={locked
			? 'Someone is on it, so the size and what it pays stay as they are.'
			: 'Not sure? Pick by how long it would take you.'}
		{error}
		disabled={locked}
		onchange={set}
	/>
{/snippet}

<div class="flex max-w-[1120px] flex-wrap items-start gap-10">
	<form
		class="flex max-w-[720px] min-w-0 flex-[999_1_520px] flex-col gap-6"
		novalidate
		onsubmit={save}
	>
		{#if !withSteps}
			<div class="flex flex-col gap-1.5">
				<label for="task-title" class="text-[15px] font-semibold">Title</label>
				<input
					id="task-title"
					class="field {errors.title ? 'border-rose-600' : ''}"
					placeholder="For example: Translate the RCOS glossary into Spanish"
					maxlength={LIMITS.title.max}
					aria-invalid={errors.title ? true : undefined}
					aria-describedby={errors.title ? 'task-title-error' : undefined}
					bind:value={title}
				/>
				{#if errors.title}<p id="task-title-error" class="text-sm text-rose-700">
						{errors.title}
					</p>{/if}
			</div>
			<MarkdownField
				id="task-description"
				label="What needs doing"
				bind:value={descriptionMd}
				maxlength={LIMITS.description.max}
				hint="The first line shows on the task list."
				error={errors.descriptionMd}
			/>
			<div class="flex flex-col gap-1.5">
				<label for="task-done" class="text-[15px] font-semibold">Done when</label>
				<input
					id="task-done"
					class="field {errors.deliverable ? 'border-rose-600' : ''}"
					placeholder="How will you know it's finished?"
					maxlength={LIMITS.deliverable.max}
					aria-invalid={errors.deliverable ? true : undefined}
					aria-describedby={errors.deliverable ? 'task-done-error' : undefined}
					bind:value={deliverable}
				/>
				{#if errors.deliverable}<p id="task-done-error" class="text-sm text-rose-700">
						{errors.deliverable}
					</p>{/if}
			</div>
			{@render sizeField(size, (v) => (size = v), errors.size, mode === 'edit' && sizeLocked)}
		{:else}
			<div class="flex flex-col gap-1.5">
				<label for="group-title" class="text-[15px] font-semibold">Title of the whole task</label>
				<input
					id="group-title"
					class="field {errors.title ? 'border-rose-600' : ''}"
					maxlength={LIMITS.groupTitle.max}
					aria-invalid={errors.title ? true : undefined}
					aria-describedby="group-title-hint"
					bind:value={groupTitle}
				/>
				{#if errors.title}<p class="text-sm text-rose-700">{errors.title}</p>{/if}
				<p id="group-title-hint" class="text-[13px] text-ecohubs-muted">
					Shown on the card above the steps.
				</p>
			</div>
			{#if errors.steps}<p class="text-sm text-rose-700">{errors.steps}</p>{/if}
			<ol class="flex flex-col gap-3">
				{#each steps as step, i (step.key)}
					{@const open = openKey === step.key}
					{@const hasError = Object.keys(errors).some((k) => k.startsWith(`steps.${i}.`))}
					<li
						class="flex flex-col gap-4 rounded-2xl border bg-white {open
							? 'border-ecohubs-dark p-[18px]'
							: hasError
								? 'border-rose-600 px-4 py-3.5'
								: 'border-stone-200 px-4 py-3.5'}"
					>
						<div class="flex items-center gap-3">
							<span
								class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs {open
									? 'bg-ecohubs-dark text-white'
									: 'bg-ecohubs-ivory text-ecohubs-dark'}">{i + 1}</span
							>
							<span class="min-w-0 flex-1">
								{#if open}
									<span class="font-semibold">Step {i + 1}</span>
								{:else}
									<span class="block truncate font-semibold">{step.title || `Step ${i + 1}`}</span>
									<span class="font-mono text-xs text-stone-600">{stepSummary(step, i)}</span>
								{/if}
							</span>
							{#if i > 0}
								<button
									type="button"
									class="icon"
									aria-label="Move step {i + 1} up"
									onclick={() => (steps = moveStep(steps, i, -1))}
								>
									<svg
										width="14"
										height="14"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"></path></svg
									>
								</button>
							{/if}
							{#if i < steps.length - 1}
								<button
									type="button"
									class="icon"
									aria-label="Move step {i + 1} down"
									onclick={() => (steps = moveStep(steps, i, 1))}
								>
									<svg
										width="14"
										height="14"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"></path></svg
									>
								</button>
							{/if}
							{#if open}
								<button type="button" class="txt text-rose-800" onclick={() => remove(i)}
									>Remove</button
								>
							{:else}
								<button type="button" class="txt" onclick={() => (openKey = step.key)}>Open</button>
							{/if}
						</div>
						{#if open}
							<div class="flex flex-col gap-1.5">
								<label for="step-{step.key}-title" class="text-[15px] font-semibold">Title</label>
								<input
									id="step-{step.key}-title"
									class="field"
									maxlength={LIMITS.title.max}
									bind:value={step.title}
								/>
								{#if errors[`steps.${i}.title`]}<p class="text-sm text-rose-700">
										{errors[`steps.${i}.title`]}
									</p>{/if}
							</div>
							<MarkdownField
								id="step-{step.key}-description"
								label="What needs doing"
								rows={3}
								maxlength={LIMITS.description.max}
								bind:value={step.descriptionMd}
								error={errors[`steps.${i}.descriptionMd`]}
							/>
							<div class="flex flex-col gap-1.5">
								<label for="step-{step.key}-done" class="text-[15px] font-semibold">Done when</label
								>
								<input
									id="step-{step.key}-done"
									class="field"
									maxlength={LIMITS.deliverable.max}
									bind:value={step.deliverable}
								/>
								{#if errors[`steps.${i}.deliverable`]}<p class="text-sm text-rose-700">
										{errors[`steps.${i}.deliverable`]}
									</p>{/if}
							</div>
							{#if i > 0}
								<fieldset>
									<legend class="mb-1.5 text-[15px] font-semibold">Starts after</legend>
									<div class="flex flex-wrap gap-2">
										{#each steps.slice(0, i) as earlier, j (earlier.key)}
											{@const on = step.startsAfter.includes(earlier.key)}
											<label
												class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[14.5px] {on
													? 'border-ecohubs-dark bg-ecohubs-ivory'
													: 'border-stone-300 bg-white'}"
											>
												<input
													type="checkbox"
													class="accent-ecohubs-dark"
													checked={on}
													onchange={() => toggleAfter(step, earlier.key)}
												/>
												Step {j + 1}{earlier.title ? `, ${earlier.title}` : ''}
											</label>
										{/each}
									</div>
									<p class="mt-1.5 text-[13px] text-ecohubs-muted">
										{step.startsAfter.length === 0
											? 'Nothing ticked: anyone can take this step at once.'
											: step.startsAfter.length === 1
												? 'Nobody can take this step until that one is done.'
												: 'Nobody can take this step until all of those are done.'}
									</p>
									{#if errors[`steps.${i}.startsAfter`]}<p class="text-sm text-rose-700">
											{errors[`steps.${i}.startsAfter`]}
										</p>{/if}
								</fieldset>
							{/if}
							{@render sizeField(
								step.size,
								(v) => (step.size = v),
								errors[`steps.${i}.size`],
								false
							)}
						{/if}
					</li>
				{/each}
			</ol>
		{/if}

		<div class="flex flex-col gap-3.5 border-t border-stone-200 pt-4">
			<button
				type="button"
				class="txt self-start text-stone-700"
				aria-expanded={moreOpen}
				onclick={() => (moreOpen = !moreOpen)}>{moreOpen ? 'Fewer options' : 'More options'}</button
			>
			{#if moreOpen}
				<Select
					options={audienceOptions}
					value={whoCanTake}
					onchange={(v) => (whoCanTake = v)}
					label="Who can work on it"
					hint={withSteps ? `${audienceHint} Applies to every step.` : audienceHint}
					error={errors.whoCanTake}
					compact
				/>
			{/if}
			{#if mode === 'new' && canPostSteps}
				{#if !withSteps}
					<div>
						<button type="button" class="txt" onclick={addFirstStep}>+ Add a step</button>
						<p class="mt-1 text-[13px] text-ecohubs-muted">
							For work in parts that follow each other, like plan, then do, then report.
						</p>
					</div>
				{:else if steps.length < POLICY.tasks.maxSteps}
					<button type="button" class="txt self-start" onclick={addStep}>+ Add another step</button>
				{/if}
			{/if}
		</div>

		<div class="flex flex-wrap items-center gap-3">
			<button type="submit" class="btn-primary min-h-12 px-6 text-[15px]" disabled={sending}
				>{submitLabel}</button
			>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in both branches; the rule can't follow the condition -->
			<a
				href={cancelTaskId
					? resolve('/(app)/tasks/[id]', { id: cancelTaskId })
					: resolve('/(app)/tasks')}
				class="btn-secondary min-h-12 text-[15px]">Cancel</a
			>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
	</form>

	<aside
		class="flex max-w-[340px] min-w-0 flex-[1_1_280px] flex-col gap-3 rounded-[20px] bg-ecohubs-ivory p-[22px]"
		aria-labelledby="pays"
	>
		<p id="pays" class="font-mono text-[11px] tracking-[0.18em] text-ecohubs-dark uppercase">
			What it pays
		</p>
		{#if !withSteps}
			{#if single}
				{@const pay = taskPayout({ base: single.eco, bonusEarned: true, wentOverdue: false })}
				{@const late = taskPayout({ base: single.eco, bonusEarned: false, wentOverdue: true })}
				<p class="font-serif text-[30px] font-medium text-ecohubs-dark">
					{single.eco} ECO · {single.xp} XP
				</p>
				<p class="text-[14.5px] leading-relaxed text-stone-700">
					Finished within {POLICY.tasks.daysToFinish} days: {pay.taskEco} ECO. Late: {late.taskEco} ECO.
				</p>
			{:else}
				<p class="font-serif text-[30px] font-medium text-ecohubs-dark">Pick a size</p>
				<p class="text-[14.5px] leading-relaxed text-stone-700">
					The size sets what the task pays.
				</p>
			{/if}
		{:else}
			<dl class="flex flex-col gap-2 text-[14.5px]">
				{#each steps as s, i (s.key)}
					<div class="flex justify-between gap-3">
						<dt>Step {i + 1}{s.size ? `, ${getSize(s.size).label}` : ''}</dt>
						<dd class="font-mono text-[13px]">
							{s.size ? `${getSize(s.size).eco} ECO` : 'Pick a size'}
						</dd>
					</div>
				{/each}
				{#if allSized}
					<div class="flex justify-between gap-3">
						<dt>When all are done</dt>
						<dd class="font-mono text-[13px]">+{bonus} ECO</dd>
					</div>
					<div class="flex justify-between gap-3 border-t border-stone-300 pt-2 font-semibold">
						<dt>In all</dt>
						<dd class="font-mono text-[13px]">
							{bases.reduce((a, b) => a + b, 0) + bonus} ECO · {xpFromEco(
								bases.reduce((a, b) => a + b, 0) + bonus
							)} XP
						</dd>
					</div>
				{/if}
			</dl>
			{#if sharesLine}<p class="text-[13.5px] leading-normal text-stone-600">{sharesLine}</p>{/if}
		{/if}
		<p class="text-[13.5px] leading-normal text-stone-600">EcoHubs pays it.</p>
	</aside>
</div>

<style>
	.txt {
		min-height: 40px;
		font-size: 14.5px;
		font-weight: 500;
		color: var(--color-ecohubs-dark);
	}
	.icon {
		display: inline-flex;
		height: 40px;
		width: 40px;
		align-items: center;
		justify-content: center;
		border-radius: 999px;
		border: 1px solid var(--color-stone-300);
		color: var(--color-stone-700);
	}
	.icon:hover {
		border-color: var(--color-ecohubs-dark);
	}
</style>
