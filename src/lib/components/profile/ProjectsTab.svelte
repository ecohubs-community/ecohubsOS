<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { PROFILE_LIMITS, type Project } from '$lib/profile-options';
	import { patchProfile } from '$lib/profile-save';
	import SaveBar from './SaveBar.svelte';

	let { initial, ownId }: { initial: Project[]; ownId: string } = $props();

	interface Card extends Project {
		key: number;
	}

	let nextKey = 0;
	const startCards = (): Card[] => initial.map((p) => ({ ...p, key: nextKey++ }));
	let cards = $state<Card[]>(startCards());

	let busy = $state(false);
	let problem = $state<string | null>(null);
	// "Saved." holds only while the cards still match what was sent.
	let savedAs = $state<string | null>(null);
	const saved = $derived(savedAs !== null && savedAs === JSON.stringify(draft()));

	const full = $derived(cards.length >= PROFILE_LIMITS.projects);

	function add() {
		if (!full) cards.push({ title: '', description: '', url: '', key: nextKey++ });
	}

	const isEmpty = (c: Project) => !c.title.trim() && !c.description.trim() && !c.url.trim();

	/** What a save sends. Cards left completely empty are dropped. */
	function draft(): Project[] {
		return cards
			.filter((c) => !isEmpty(c))
			.map(({ title, description, url }) => ({ title, description, url }));
	}

	async function save() {
		busy = true;
		problem = null;
		savedAs = null;
		const projects = draft();
		problem = await patchProfile({ projects });
		if (!problem) {
			savedAs = JSON.stringify(projects);
			cards = cards.filter((c) => !isEmpty(c));
			await invalidateAll();
		}
		busy = false;
	}
</script>

<div class="flex flex-col gap-4">
	<section class="card p-6">
		<h2 class="font-serif text-[21px] font-medium">Projects</h2>
		<p class="mt-1.5 text-sm leading-normal text-stone-700">
			Up to {PROFILE_LIMITS.projects} things you have built or are working on, each with a link. Projects
			show on your profile whatever you choose for contact details.
		</p>

		{#if cards.length === 0}
			<p
				class="mt-[18px] rounded-2xl border border-dashed border-stone-300 p-[18px] text-[14.5px] text-stone-600"
			>
				No projects yet.
			</p>
		{/if}

		{#each cards as card, i (card.key)}
			<div class="mt-4 flex flex-col gap-3 rounded-2xl border border-stone-200 p-[18px]">
				<label class="flex flex-col gap-1 text-[13.5px] font-semibold"
					>Title
					<input
						bind:value={card.title}
						maxlength={PROFILE_LIMITS.projectTitle}
						class="field font-normal"
					/>
				</label>
				<label class="flex flex-col gap-1 text-[13.5px] font-semibold"
					>Short description
					<textarea
						rows="2"
						bind:value={card.description}
						maxlength={PROFILE_LIMITS.projectDescription}
						class="field resize-y leading-normal font-normal"
					></textarea>
					<span class="text-[12.5px] font-normal text-stone-600"
						>Up to {PROFILE_LIMITS.projectDescription} characters</span
					>
				</label>
				<label class="flex flex-col gap-1 text-[13.5px] font-semibold"
					>Link
					<input
						type="url"
						inputmode="url"
						placeholder="https://"
						bind:value={card.url}
						maxlength={PROFILE_LIMITS.projectUrl}
						class="field font-normal"
					/>
				</label>
				<button
					type="button"
					class="min-h-10 cursor-pointer self-start px-1 text-[13.5px] font-medium text-rose-800"
					onclick={() => cards.splice(i, 1)}>Remove this project</button
				>
			</div>
		{/each}

		{#if full}
			<p class="mt-4 text-[13.5px] text-stone-600">
				That’s {PROFILE_LIMITS.projects} projects, the most a profile shows. Remove one to add another.
			</p>
		{:else}
			<button type="button" class="btn-secondary mt-4 min-h-11" onclick={add}
				>+ Add a project</button
			>
		{/if}
	</section>

	<SaveBar what="projects" {ownId} {busy} {problem} {saved} onsave={save} />
</div>
