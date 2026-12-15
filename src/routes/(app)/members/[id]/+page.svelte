<script lang="ts">
	import { resolve } from '$app/paths';
	import Avatar from '$lib/components/members/Avatar.svelte';
	import RoleTag from '$lib/components/members/RoleTag.svelte';
	import ContactPanel from '$lib/components/members/ContactPanel.svelte';
	import ThanksCard from '$lib/components/thanks/ThanksCard.svelte';
	import ThanksForm from '$lib/components/thanks/ThanksForm.svelte';

	let { data } = $props();

	/** Thank-yous shown before "Show all". */
	const FEW = 5;

	// Both start over on another member's profile, and only there: a refresh of
	// this one gives the same id, which leaves them as they are.
	const profileId = $derived(data.profile.id);
	let thanking = $derived.by(() => {
		void profileId;
		return false;
	});
	let showAll = $derived.by(() => {
		void profileId;
		return false;
	});

	const p = $derived(data.profile);
	const shownThanks = $derived(showAll ? data.thanks : data.thanks.slice(0, FEW));
	const facts = $derived(
		[
			p.location,
			p.languages.length ? `Speaks ${p.languages.join(', ')}` : '',
			p.time ? (p.time === 'It varies' ? 'Hours vary' : `Gives ${p.time}`) : ''
		].filter(Boolean)
	);
	const MODE_TEXT: Record<string, string> = {
		nobody: 'Members see no way to contact you.',
		request: 'Members see these only after you accept their request.',
		all: 'Every member sees these.'
	};
</script>

<svelte:head><title>{p.name} · ecohubsOS</title></svelte:head>

<a
	href={resolve('/members')}
	class="-mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ecohubs-dark"
>
	<svg
		width="16"
		height="16"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"><path d="M15 6l-6 6 6 6"></path></svg
	>Members
</a>

{#if data.isSelf}
	<p
		class="mt-2 max-w-[1080px] rounded-2xl border border-stone-200 bg-ecohubs-ivory px-5 py-3.5 text-[14.5px] leading-relaxed"
	>
		This is your profile as other members see it. <a href={resolve('/profile')} class="link"
			>Edit your profile</a
		>
	</p>
{/if}

<header class="mt-3 mb-7 flex max-w-[1080px] flex-wrap items-start gap-4 sm:items-center sm:gap-6">
	<Avatar initials={p.initials} src={p.avatar} size="lg" />
	<div class="flex min-w-0 flex-[1_1_300px] flex-col gap-2">
		<h1 class="font-serif text-[1.9rem] leading-tight font-medium sm:text-[2.4rem]">{p.name}</h1>
		<div class="flex flex-wrap items-center gap-2">
			<RoleTag role={p.role} label={p.roleLabel} />
			<span class="text-[13.5px] text-stone-600">Member since {p.since}</span>
		</div>
		{#if facts.length}
			<p class="text-[14.5px] leading-normal text-stone-700">{facts.join(' · ')}</p>
		{/if}
	</div>
	{#if data.giving}
		<button type="button" class="btn-secondary min-h-11 bg-white" onclick={() => (thanking = true)}
			>Say thanks</button
		>
	{/if}
</header>

<div class="grid max-w-[1080px] gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
	<div class="flex min-w-0 flex-col gap-4">
		{#if p.bio}
			<section class="card p-6">
				<h2 class="mb-2.5 font-serif text-xl font-medium">About</h2>
				<p class="text-[15.5px] leading-relaxed whitespace-pre-line text-stone-800">{p.bio}</p>
			</section>
		{/if}

		{#if p.whyJoined}
			<section class="card p-6">
				<h2 class="mb-2.5 font-serif text-xl font-medium">Why {p.first} joined EcoHubs</h2>
				<p class="font-story text-[17px] leading-relaxed whitespace-pre-line text-stone-800 italic">
					{p.whyJoined}
				</p>
			</section>
		{/if}

		{#if p.contribution || p.tags.length}
			<section class="card p-6">
				<h2 class="mb-2.5 font-serif text-xl font-medium">
					{p.contribution ? `What ${p.first} would like to contribute` : 'Areas of experience'}
				</h2>
				{#if p.contribution}
					<p class="text-[15.5px] leading-relaxed whitespace-pre-line text-stone-800">
						{p.contribution}
					</p>
				{/if}
				{#if p.tags.length}
					{#if p.contribution}
						<p class="kicker mt-[18px] mb-2">Areas of experience</p>
					{/if}
					<ul class="flex flex-wrap gap-1.5">
						{#each p.tags as tag (tag)}
							<li class="rounded-full bg-ecohubs-ivory px-3 py-1 text-[13px] text-stone-700">
								{tag}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		{#if p.projects.length}
			<section class="card p-6">
				<h2 class="mb-1 font-serif text-xl font-medium">Projects</h2>
				{#each p.projects as project, i (i)}
					<div class="mt-3 border-t border-stone-100 pt-3.5">
						<p class="text-base font-semibold">{project.title}</p>
						{#if project.description}
							<p class="mt-1 text-[14.5px] leading-normal text-stone-700">{project.description}</p>
						{/if}
						{#if project.url}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- a member's external project link, validated as http(s) on save -->
							<a
								href={project.url}
								target="_blank"
								rel="noopener noreferrer nofollow ugc"
								class="inline-flex min-h-9 items-center text-sm font-medium break-all text-ecohubs-dark"
								>{project.linkText} ↗</a
							>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/if}
					</div>
				{/each}
			</section>
		{/if}

		{#if p.hopingToLearn || p.values.length}
			<div class="grid gap-4 sm:grid-cols-2">
				{#if p.hopingToLearn}
					<section class="card p-6">
						<h2 class="mb-2.5 font-serif text-lg font-medium">Hoping to learn</h2>
						<p class="text-[15px] leading-relaxed whitespace-pre-line text-stone-800">
							{p.hopingToLearn}
						</p>
					</section>
				{/if}
				{#if p.values.length}
					<section class="card p-6">
						<h2 class="mb-2.5 font-serif text-lg font-medium">Values that matter most</h2>
						<ul class="flex flex-wrap gap-1.5">
							{#each p.values as value (value)}
								<li
									class="rounded-full border border-ecohubs-light px-3 py-1 font-story text-[15px] text-ecohubs-dark italic"
								>
									{value}
								</li>
							{/each}
						</ul>
					</section>
				{/if}
			</div>
		{/if}

		{#if !p.bio && !p.whyJoined && !p.contribution && !p.tags.length && !p.projects.length && !p.hopingToLearn && !p.values.length}
			<p class="card p-6 text-[15px] text-stone-600">
				{data.isSelf
					? 'Your profile is empty so far. Members see your name and how to reach you.'
					: `${p.first} hasn’t written anything here yet.`}
			</p>
		{/if}

		{#if data.thanks.length > 0}
			<section class="card p-6" aria-labelledby="thanks">
				<h2 id="thanks" class="font-serif text-xl font-medium">Thanks</h2>
				<p class="mt-1 mb-4 text-[14.5px] text-stone-600">
					What members thanked {data.isSelf ? 'you' : p.first} for. Everyone in EcoHubs can see these.
				</p>
				<ul class="flex flex-col gap-3">
					{#each shownThanks as t (t.id)}
						<li><ThanksCard thanks={t} now={new Date(data.now)} canHide={data.canHideThanks} /></li>
					{/each}
				</ul>
				{#if !showAll && data.thanks.length > FEW}
					<button type="button" class="btn-secondary mt-4 min-h-11" onclick={() => (showAll = true)}
						>Show all {data.thanks.length}</button
					>
				{/if}
			</section>
		{/if}
	</div>

	<div class="order-first flex flex-col gap-4 self-start lg:sticky lg:top-6 lg:order-none">
		<ContactPanel
			contact={data.contact}
			first={p.first}
			ownerId={p.id}
			selfNote={data.isSelf && data.contactMode ? MODE_TEXT[data.contactMode] : null}
		/>

		<section
			aria-label="In EcoHubs"
			class="rounded-2xl border border-stone-200/80 bg-ecohubs-ivory px-6 py-5"
		>
			<p class="kicker">In EcoHubs</p>
			<dl class="mt-3.5 flex flex-wrap gap-x-7 gap-y-2.5">
				<div>
					<dt class="text-[12.5px] text-stone-600">Level</dt>
					<dd class="mt-0.5 font-serif text-[24px] leading-tight font-medium tabular-nums">
						{data.points.level}
					</dd>
				</div>
				<div>
					<dt class="text-[12.5px] text-stone-600">XP</dt>
					<dd class="mt-0.5 font-serif text-[24px] leading-tight font-medium tabular-nums">
						{data.points.xp.toLocaleString('en-US')}
					</dd>
				</div>
				<div>
					<dt class="text-[12.5px] text-stone-600">ECO</dt>
					<dd class="mt-0.5 font-serif text-[24px] leading-tight font-medium tabular-nums">
						{data.points.eco.toLocaleString('en-US')}
					</dd>
				</div>
			</dl>
			<p class="mt-3 text-[13px] leading-normal text-stone-600">
				Earned through tasks, the Wayfinder videos and rewards from stewards. Members can also give
				each other ECO.
			</p>
		</section>
	</div>
</div>

{#if thanking && data.giving}
	<ThanksForm
		to={{ id: p.id, name: p.name }}
		giving={data.giving}
		onclose={() => (thanking = false)}
	/>
{/if}
