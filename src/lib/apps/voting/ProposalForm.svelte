<script lang="ts">
	import Icon from '@iconify/svelte';
	import MarkdownEditor from './MarkdownEditor.svelte';
	import type { ProposalType, TagOption } from './types';
	import { beforeNavigate } from '$app/navigation';

	interface Props {
		availableTags: TagOption[];
		/**
		 * Whether the author may pick `strategic` or `constitutional`. Members
		 * may not — those types change direction or the rules themselves, so they
		 * stay with stewards and admins. The server enforces the same split; this
		 * only keeps the picker honest about it.
		 */
		canAuthorGovernance: boolean;
		onCancel: () => void;
		onCreated: (id: string) => void;
	}

	let { availableTags, canAuthorGovernance, onCancel, onCreated }: Props = $props();

	const TITLE_MAX = 140;
	const BODY_MAX = 10000;
	const MOTION_MAX = 5000;
	const TAG_MAX = 5;

	let type = $state<ProposalType>('operational');
	let title = $state('');
	let body = $state('');
	let motion = $state('');
	let tagInput = $state('');
	let tags = $state<string[]>([]);
	let submitting = $state(false);
	let submittedSuccessfully = $state(false);
	let error = $state<string | null>(null);

	// Collapsed by default: most proposals are a question to the community, not
	// a text to ratify, and an empty motion box invites people to fill it in
	// with a restatement of the description.
	let motionOpen = $state(false);

	const titleOver = $derived(title.length > TITLE_MAX);
	const bodyOver = $derived(body.length > BODY_MAX);
	const motionOver = $derived(motion.length > MOTION_MAX);

	// Form has unsaved changes whenever the user has typed anything OR
	// added a tag. Once submission succeeds, dirty resets to false so
	// the unmount cleanup doesn't trip the discard prompt.
	const dirty = $derived(
		!submittedSuccessfully &&
			(title.trim().length > 0 ||
				body.trim().length > 0 ||
				motion.trim().length > 0 ||
				tags.length > 0 ||
				tagInput.trim().length > 0)
	);

	const DISCARD_PROMPT = 'You have an unsaved proposal draft. Discard it?';

	function confirmDiscard(): boolean {
		if (!dirty) return true;
		return window.confirm(DISCARD_PROMPT);
	}

	function handleCancel() {
		if (confirmDiscard()) onCancel();
	}

	// Leaving for another page inside ecohubsOS asks first, the same way
	// Cancel does. Reloads and tab closes are covered by the handler below.
	beforeNavigate((nav) => {
		if (nav.type === 'leave') return;
		if (!confirmDiscard()) nav.cancel();
	});

	// Browser-level navigation / tab close. The browser displays a
	// generic "Leave site?" prompt — text isn't customisable in
	// modern browsers. Only attached while dirty so non-edited
	// sessions don't get the prompt.
	$effect(() => {
		if (!dirty) return;
		const handler = (e: BeforeUnloadEvent) => {
			e.preventDefault();
			// Required by some legacy browsers to actually surface the prompt.
			e.returnValue = '';
		};
		window.addEventListener('beforeunload', handler);
		return () => window.removeEventListener('beforeunload', handler);
	});

	function normaliseTag(raw: string): string | null {
		const trimmed = raw.trim().toLowerCase().replace(/\s+/g, '-');
		if (!trimmed) return null;
		if (trimmed.length > 30) return null;
		if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) return null;
		return trimmed;
	}

	function addTag(raw: string) {
		const norm = normaliseTag(raw);
		if (!norm) return;
		if (tags.includes(norm)) return;
		if (tags.length >= TAG_MAX) return;
		tags = [...tags, norm];
		tagInput = '';
	}

	function removeTag(t: string) {
		tags = tags.filter((x) => x !== t);
	}

	function onTagKeyDown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ',') {
			e.preventDefault();
			addTag(tagInput);
		} else if (e.key === 'Backspace' && tagInput === '' && tags.length > 0) {
			tags = tags.slice(0, -1);
		}
	}

	const tagSuggestions = $derived(
		availableTags
			.map((t) => t.tag)
			.filter((t) => !tags.includes(t))
			.filter((t) => (tagInput ? t.includes(tagInput.toLowerCase()) : true))
			.slice(0, 8)
	);

	async function submit() {
		error = null;
		if (title.trim().length === 0) {
			error = 'Title is required';
			return;
		}
		if (titleOver) {
			error = `Title must be ≤ ${TITLE_MAX} characters`;
			return;
		}
		if (body.trim().length === 0) {
			error = 'Body is required';
			return;
		}
		if (bodyOver) {
			error = `Body must be ≤ ${BODY_MAX} characters`;
			return;
		}
		if (motionOver) {
			error = `Motion must be ≤ ${MOTION_MAX} characters`;
			return;
		}

		submitting = true;
		try {
			const res = await fetch('/api/proposals', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				// Whitespace-only means "no motion" — the same rule the server applies.
				body: JSON.stringify({
					type,
					title: title.trim(),
					body,
					motion: motion.trim() ? motion : undefined,
					tags
				})
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				throw new Error(err.message || `Failed (${res.status})`);
			}
			const data = await res.json();
			submittedSuccessfully = true;
			onCreated(data.proposal.id);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to create proposal';
		} finally {
			submitting = false;
		}
	}
</script>

<div class="flex flex-col gap-6">
	<button
		type="button"
		class="-ml-1 inline-flex h-10 items-center gap-1 self-start rounded-full px-2 text-sm text-stone-600 transition-colors hover:text-ecohubs-dark"
		onclick={handleCancel}
	>
		<Icon icon="tabler:chevron-left" class="h-4 w-4" />
		Back to proposals
	</button>

	<h2 class="font-serif text-2xl font-medium tracking-tight">New proposal</h2>

	{#if error}
		<div class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
			{error}
		</div>
	{/if}

	<div class="card flex flex-col gap-6 p-5 sm:p-6">
		<div class="flex flex-col gap-2">
			<label for="proposal-type" class="text-sm font-medium text-stone-800">Type</label>
			<select id="proposal-type" class="field" bind:value={type}>
				<option value="operational">Operational — 3 day vote</option>
				<option value="strategic" disabled={!canAuthorGovernance}>
					Strategic — 5 day deliberation, 7 day vote
				</option>
				<option value="constitutional" disabled={!canAuthorGovernance}>
					Constitutional — 15 day deliberation, 14 day vote, 30 day ratification
				</option>
			</select>
			{#if !canAuthorGovernance}
				<!-- Shown rather than hiding the options: knowing the other two types
				     exist, and who carries them, is the useful part. -->
				<p class="text-[13px] leading-relaxed text-stone-500">
					Members propose operational changes, the day-to-day decisions. Strategic and
					constitutional proposals change our direction or our rules, so a steward or admin carries
					those forward. Bring the idea to Discord and we'll go from there.
				</p>
			{/if}
		</div>

		<div class="flex flex-col gap-2">
			<label
				for="proposal-title"
				class="flex items-center justify-between text-sm font-medium text-stone-800"
			>
				Title
				<span
					class="font-mono text-[11px] font-normal {titleOver ? 'text-rose-700' : 'text-stone-500'}"
					>{title.length} / {TITLE_MAX}</span
				>
			</label>
			<input
				id="proposal-title"
				class="field {titleOver ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500' : ''}"
				aria-invalid={titleOver}
				type="text"
				bind:value={title}
				maxlength={TITLE_MAX + 20}
				placeholder="A short, clear title"
			/>
		</div>

		<div class="flex flex-col gap-2">
			<span class="text-sm font-medium text-stone-800">Description</span>
			<span class="-mt-1 text-[13px] leading-relaxed text-stone-500">
				What the proposal is about: the context, the reasoning, the ask. Markdown works here.
			</span>
			<MarkdownEditor bind:value={body} maxLength={BODY_MAX} />
		</div>

		<div class="flex flex-col gap-2">
			<button
				type="button"
				class="-ml-1 inline-flex min-h-10 items-center gap-1.5 self-start rounded-full px-1 text-sm font-medium text-stone-800 transition-colors hover:text-ecohubs-dark"
				aria-expanded={motionOpen}
				aria-controls="proposal-motion"
				onclick={() => (motionOpen = !motionOpen)}
			>
				<Icon icon={motionOpen ? 'tabler:chevron-down' : 'tabler:chevron-right'} class="h-4 w-4" />
				<span>Motion <span class="font-normal text-stone-500">(optional)</span></span>
				{#if !motionOpen && motion.trim()}
					<!-- Collapsing must not hide that a motion exists, or an author can
					     submit wording they've forgotten they wrote. -->
					<span class="tag bg-emerald-100 text-ecohubs-dark">written</span>
				{/if}
			</button>
			{#if motionOpen}
				<div id="proposal-motion" class="flex flex-col gap-2">
					<span class="text-[13px] leading-relaxed text-stone-500">
						The exact wording being agreed to. A Yes vote ratifies this text word for word. Leave it
						out when the vote is on a direction or a question rather than a text.
					</span>
					<MarkdownEditor
						bind:value={motion}
						maxLength={MOTION_MAX}
						rows={8}
						placeholder="We resolve that…"
					/>
				</div>
			{/if}
		</div>

		<div class="flex flex-col gap-2">
			<label for="proposal-tags" class="text-sm font-medium text-stone-800">
				Tags <span class="font-normal text-stone-500">({tags.length} / {TAG_MAX}, optional)</span>
			</label>
			<div
				class="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-2 py-1.5 focus-within:border-ecohubs-dark"
			>
				{#each tags as t (t)}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-ecohubs-ivory py-1 pr-1 pl-2.5 font-mono text-xs text-ecohubs-dark"
					>
						#{t}
						<button
							type="button"
							class="inline-flex h-6 w-6 items-center justify-center rounded-full text-stone-500 hover:bg-white hover:text-ecohubs-dark"
							onclick={() => removeTag(t)}
							aria-label="Remove tag {t}"
						>
							<Icon icon="tabler:x" class="h-3 w-3" />
						</button>
					</span>
				{/each}
				{#if tags.length < TAG_MAX}
					<input
						id="proposal-tags"
						class="min-w-32 flex-1 border-0 bg-transparent px-1.5 py-1 text-[15px] text-ecohubs-text placeholder:text-stone-400 focus:ring-0"
						bind:value={tagInput}
						onkeydown={onTagKeyDown}
						placeholder="Type and press Enter"
					/>
				{/if}
			</div>
			{#if tagSuggestions.length > 0 && tags.length < TAG_MAX}
				<div class="flex flex-wrap gap-1.5">
					{#each tagSuggestions as s (s)}
						<button
							type="button"
							class="inline-flex min-h-8 items-center rounded-full border border-stone-200 bg-white px-3 font-mono text-xs text-stone-600 transition-colors hover:border-ecohubs-dark hover:text-ecohubs-dark"
							onclick={() => addTag(s)}>#{s}</button
						>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<div class="flex flex-wrap justify-end gap-2">
		<button type="button" class="btn-secondary" onclick={handleCancel} disabled={submitting}>
			Cancel
		</button>
		<button
			type="button"
			class="btn-primary"
			onclick={submit}
			disabled={submitting || titleOver || bodyOver || motionOver}
		>
			{submitting ? 'Submitting…' : 'Submit proposal'}
		</button>
	</div>
</div>
