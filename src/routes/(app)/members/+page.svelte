<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Avatar from '$lib/components/members/Avatar.svelte';
	import RoleTag from '$lib/components/members/RoleTag.svelte';

	let { data } = $props();

	// Search is the only control. The list is small, so it runs in the browser
	// over text the server prepared; contact details are never in it.
	let query = $state(page.url.searchParams.get('q') ?? '');

	const needle = $derived(query.trim().toLowerCase());
	const shown = $derived(
		needle ? data.members.filter((m) => m.search.includes(needle)) : data.members
	);
	const countLine = $derived(
		shown.length === data.members.length
			? `${data.members.length} members`
			: `${shown.length} of ${data.members.length} members`
	);
</script>

<svelte:head><title>Members · ecohubsOS</title></svelte:head>

<header class="mb-6 max-w-2xl">
	<p class="kicker mb-3">Community</p>
	<h1 class="font-serif text-[2rem] leading-tight font-medium tracking-tight sm:text-[2.5rem]">
		Members
	</h1>
	<p class="mt-2.5 text-base leading-relaxed text-stone-600">
		Everyone taking part in EcoHubs right now. Open a profile to see what someone works on and
		whether you can get in touch.
	</p>
</header>

<label class="flex max-w-lg flex-col gap-1.5 text-[13px] font-medium text-stone-700">
	Search
	<input
		type="search"
		bind:value={query}
		placeholder="Name, place, language or skill"
		class="w-full rounded-full border border-stone-300 bg-white px-[18px] py-3 text-[15px] focus:border-ecohubs-dark focus:ring-ecohubs-dark"
	/>
</label>

<p class="mt-5 mb-3 text-[13.5px] text-stone-600" aria-live="polite">{countLine}</p>

{#if shown.length > 0}
	<ul class="grid max-w-6xl gap-4 sm:grid-cols-2 xl:grid-cols-3">
		{#each shown as m (m.id)}
			<li>
				<a
					href={resolve('/(app)/members/[id]', { id: m.id })}
					class="card flex h-full flex-col gap-2.5 p-[18px] transition-colors hover:border-ecohubs-primary/50"
				>
					<span class="flex items-center gap-3">
						<Avatar initials={m.initials} src={m.avatar} />
						<span class="flex min-w-0 flex-col gap-1.5">
							<span class="font-serif text-lg leading-tight font-medium">{m.name}</span>
							<RoleTag role={m.role} label={m.roleLabel} />
						</span>
					</span>
					{#if m.location || m.languages.length}
						<span class="text-[13.5px] leading-snug text-stone-600">
							{[m.location, m.languages.join(', ')].filter(Boolean).join(' · ')}
						</span>
					{/if}
					{#if m.line}
						<span class="text-[14.5px] leading-normal text-stone-800">{m.line}</span>
					{/if}
					{#if m.tags.length}
						<span class="flex flex-wrap gap-1.5">
							{#each m.tags.slice(0, 3) as tag (tag)}
								<span class="rounded-full bg-ecohubs-ivory px-2.5 py-1 text-xs text-stone-700"
									>{tag}</span
								>
							{/each}
						</span>
					{/if}
					<span
						class={[
							'mt-auto border-t border-stone-100 pt-3 text-[13px]',
							m.reach === 'No contact details shared'
								? 'text-stone-600'
								: 'font-medium text-ecohubs-dark'
						]}>{m.reach}</span
					>
				</a>
			</li>
		{/each}
	</ul>
{:else if needle}
	<div class="card max-w-xl px-7 py-8">
		<p class="font-serif text-[22px] leading-snug font-medium">Nobody matches “{query.trim()}”</p>
		<p class="mt-2.5 text-[15px] leading-relaxed text-stone-700">
			Search looks at names, places, languages, areas of experience and projects. Try a shorter or
			broader word.
		</p>
		<p class="mt-2.5 text-[15px] leading-relaxed text-stone-700">
			Members on standby aren’t shown until they come back. If you need someone for EcoHubs work, a
			steward can help you find the right person.
		</p>
		<button type="button" class="btn-primary mt-5 min-h-11" onclick={() => (query = '')}
			>Clear the search</button
		>
	</div>
{:else}
	<div class="card max-w-xl px-7 py-8">
		<p class="font-serif text-[22px] font-medium">Nobody is listed yet</p>
	</div>
{/if}

<p class="mt-7 max-w-2xl text-[13.5px] leading-relaxed text-stone-600">
	Members on standby are hidden until they return. Contact details appear only where a member chose
	to share them. <a href={resolve('/profile')} class="link">Edit your own profile</a>
</p>
