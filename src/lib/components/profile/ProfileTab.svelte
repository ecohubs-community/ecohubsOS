<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import {
		EXPERIENCE_AREAS,
		joinLanguages,
		PROFILE_LIMITS,
		PROFILE_VALUES,
		TIME_OPTIONS
	} from '$lib/profile-options';
	import { patchProfile, type ProfileForm } from '$lib/profile-save';
	import Chip from './Chip.svelte';
	import FromApplication from './FromApplication.svelte';
	import PhotoField from './PhotoField.svelte';
	import SaveBar from './SaveBar.svelte';
	import TagEditor from './TagEditor.svelte';

	let {
		initial,
		fromApplication,
		ownId,
		avatar,
		initials,
		canSetSchedulingLink
	}: {
		initial: ProfileForm;
		fromApplication: string[];
		ownId: string;
		avatar: string | null;
		initials: string;
		canSetSchedulingLink: boolean;
	} = $props();

	// The form keeps its own copy, so unsaved edits survive switching tabs.
	const startForm = () => structuredClone($state.snapshot(initial));
	const startTagged = () => [...fromApplication];
	let form = $state<ProfileForm>(startForm());
	let tagged = $state<string[]>(startTagged());

	let busy = $state(false);
	let problem = $state<string | null>(null);
	// "Saved." holds only while the form still matches what was sent.
	let savedAs = $state<string | null>(null);
	const saved = $derived(savedAs !== null && savedAs === JSON.stringify(draft()));

	const fromApp = (field: string) => tagged.includes(field);

	function toggle(list: string[], item: string, max = Number.POSITIVE_INFINITY): string[] {
		if (list.includes(item)) return list.filter((x) => x !== item);
		return list.length >= max ? list : [...list, item];
	}

	function draft(): Record<string, unknown> {
		const body: Record<string, unknown> = {
			displayName: form.displayName,
			bio: form.bio,
			whyJoined: form.whyJoined,
			location: form.location,
			timePerWeek: form.timePerWeek,
			languages: form.languages,
			contribution: form.contribution,
			experienceAreas: form.experienceAreas,
			experienceCustom: form.experienceCustom,
			hopingToLearn: form.hopingToLearn,
			profileValues: form.profileValues
		};
		if (canSetSchedulingLink) body.meetingSchedulingUrl = form.meetingSchedulingUrl;
		return body;
	}

	async function save() {
		busy = true;
		problem = null;
		savedAs = null;
		// Fields stay editable while saving, so work from what was sent.
		const sent = structuredClone($state.snapshot(form));
		const body = draft();
		problem = await patchProfile(body);
		if (!problem) {
			tagged = [];
			savedAs = JSON.stringify(body);
			if (auth.user) {
				auth.setUser({
					...auth.user,
					displayName: sent.displayName.trim() || null,
					bio: sent.bio.trim() || null,
					languages: joinLanguages(sent.languages) || null,
					location: sent.location.trim() || null,
					contribution: sent.contribution.trim() || null,
					...(canSetSchedulingLink
						? { meetingSchedulingUrl: sent.meetingSchedulingUrl.trim() || null }
						: {})
				});
			}
			await invalidateAll();
		}
		busy = false;
	}
</script>

<div class="flex flex-col gap-4">
	{#if tagged.length > 0}
		<div
			role="note"
			class="rounded-2xl border border-stone-200 bg-[#f5f2ea] px-[18px] py-3.5 text-[14.5px] leading-normal text-stone-800"
		>
			Fields marked <FromApplication /> are filled in from what you wrote when you applied. Members see
			none of it until you check it and save.
		</div>
	{/if}

	<section class="card p-6">
		<h2 class="mb-[18px] font-serif text-[21px] font-medium">Photo and name</h2>
		<PhotoField {avatar} {initials} />
		<label class="mt-5 flex flex-col gap-1.5 text-[14.5px] font-semibold"
			><span
				>Name members see {#if fromApp('displayName')}<FromApplication />{/if}</span
			>
			<input
				bind:value={form.displayName}
				maxlength={PROFILE_LIMITS.displayName}
				autocomplete="name"
				class="field max-w-[420px] font-normal"
			/>
		</label>
	</section>

	<section class="card p-6">
		<h2 class="mb-[18px] font-serif text-[21px] font-medium">About you</h2>
		<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
			>Bio
			<textarea
				rows="4"
				maxlength={2000}
				placeholder="A few lines about who you are and what you do."
				bind:value={form.bio}
				class="field resize-y leading-normal font-normal"
			></textarea>
		</label>
		<div class="mt-[26px] border-t border-stone-100 pt-[26px]">
			<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
				><span
					>Why I joined EcoHubs {#if fromApp('whyJoined')}<FromApplication />{/if}</span
				>
				<textarea
					rows="3"
					maxlength={PROFILE_LIMITS.whyJoined}
					bind:value={form.whyJoined}
					class="field resize-y leading-normal font-normal"
				></textarea>
			</label>
		</div>
		<div
			class="mt-[26px] grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 border-t border-stone-100 pt-[26px]"
		>
			<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
				><span
					>Location {#if fromApp('location')}<FromApplication />{/if}</span
				>
				<input
					bind:value={form.location}
					maxlength={200}
					placeholder="e.g. Valencia, Spain"
					class="field font-normal"
				/>
			</label>
			<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
				><span
					>Time I can give {#if fromApp('timePerWeek')}<FromApplication />{/if}</span
				>
				<select bind:value={form.timePerWeek} class="field bg-white font-normal">
					<option value="">Rather not say</option>
					{#each TIME_OPTIONS as t (t.id)}
						<option value={t.id}>{t.label}</option>
					{/each}
				</select>
			</label>
		</div>
		<fieldset class="mt-[26px] min-w-0 border-t border-stone-100 pt-[26px]">
			<legend class="float-left mb-2.5 w-full p-0 text-[14.5px] font-semibold"
				>Languages {#if fromApp('languages')}<FromApplication />{/if}</legend
			>
			<div class="clear-both">
				<TagEditor
					bind:tags={form.languages}
					addLabel="Add a language"
					maxLength={PROFILE_LIMITS.languageTag}
				/>
			</div>
		</fieldset>
	</section>

	<section class="card p-6">
		<h2 class="mb-[18px] font-serif text-[21px] font-medium">What you bring</h2>
		<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
			><span
				>What I would like to contribute {#if fromApp('contribution')}<FromApplication />{/if}</span
			>
			<textarea
				rows="3"
				maxlength={2000}
				bind:value={form.contribution}
				class="field resize-y leading-normal font-normal"
			></textarea>
		</label>

		<fieldset class="mt-[26px] min-w-0 border-t border-stone-100 pt-[26px]">
			<legend class="float-left w-full p-0 text-[14.5px] font-semibold"
				>Areas of experience {#if fromApp('experienceAreas')}<FromApplication />{/if}</legend
			>
			<p class="clear-both mb-3 pt-1 text-[13px] text-stone-600">
				Tap to turn on or off. Add your own below; tap one of yours to remove it.
			</p>
			<TagEditor
				bind:tags={form.experienceCustom}
				addLabel="Add your own"
				maxLength={PROFILE_LIMITS.customTagLength}
				max={PROFILE_LIMITS.customTags}
				inputBelow
				hint="Up to {PROFILE_LIMITS.customTagLength} characters"
			>
				{#snippet before()}
					{#each EXPERIENCE_AREAS as area (area.id)}
						<Chip
							on={form.experienceAreas.includes(area.id)}
							onclick={() => (form.experienceAreas = toggle(form.experienceAreas, area.id))}
							>{area.label}</Chip
						>
					{/each}
				{/snippet}
			</TagEditor>
		</fieldset>

		<div class="mt-[26px] border-t border-stone-100 pt-[26px]">
			<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
				><span
					>What I hope to learn {#if fromApp('hopingToLearn')}<FromApplication />{/if}</span
				>
				<textarea
					rows="2"
					maxlength={PROFILE_LIMITS.hopingToLearn}
					bind:value={form.hopingToLearn}
					class="field resize-y leading-normal font-normal"
				></textarea>
			</label>
		</div>

		<fieldset class="mt-[26px] min-w-0 border-t border-stone-100 pt-[26px]">
			<legend class="float-left mb-3 w-full p-0 text-[14.5px] font-semibold"
				>Values that matter most to me, up to {PROFILE_LIMITS.values}
				{#if fromApp('profileValues')}<FromApplication />{/if}</legend
			>
			<div class="clear-both flex flex-wrap gap-1.5">
				{#each PROFILE_VALUES as value (value)}
					<Chip
						on={form.profileValues.includes(value)}
						onclick={() =>
							(form.profileValues = toggle(form.profileValues, value, PROFILE_LIMITS.values))}
						>{value}</Chip
					>
				{/each}
			</div>
		</fieldset>
	</section>

	{#if canSetSchedulingLink}
		<section class="card p-6">
			<h2 class="mb-1.5 font-serif text-[21px] font-medium">Buddy-call scheduling link</h2>
			<p class="mb-4 text-[14px] leading-normal text-stone-600">
				For stewards and admins. Your own Cal.com or Calendly link goes into the buddy-call
				invitation email. Leave it empty to use the community calendar instead.
			</p>
			<label class="flex flex-col gap-1.5 text-[14.5px] font-semibold"
				>Link
				<input
					type="url"
					inputmode="url"
					maxlength={500}
					placeholder="https://cal.com/you/buddy-call"
					bind:value={form.meetingSchedulingUrl}
					class="field font-normal"
				/>
			</label>
		</section>
	{/if}

	<SaveBar what="profile" {ownId} {busy} {problem} {saved} onsave={save} />
</div>
