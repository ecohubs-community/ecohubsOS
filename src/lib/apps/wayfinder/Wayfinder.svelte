<script lang="ts">
	import Icon from '@iconify/svelte';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { wayfinder } from '$lib/wayfinder.svelte';
	import {
		WAYFINDER_VIDEOS,
		WELCOME_VIDEO_ID,
		formatDuration,
		wayfinderTags,
		type WayfinderVideo
	} from '$lib/wayfinder/videos';

	// Fraction of a video that must be reached before it counts as watched.
	const WATCHED_THRESHOLD = 0.9;

	let videoEl: HTMLVideoElement | null = $state(null);
	/**
	 * The video whose file failed to load. Keyed by id rather than a boolean so
	 * switching to another video clears it without anyone having to remember to.
	 * The files live on the server outside the build (see README), so a missing
	 * upload shows up here instead of as a silent black box.
	 */
	let failedId = $state<string | null>(null);
	let activeTag = $state<string | null>(null);
	let justCompletedId = $state<string | null>(null);
	/**
	 * Videos with a save already in flight. `timeupdate` fires about four times a
	 * second, and `wayfinder.hasWatched` does not turn true until the request
	 * comes back — so without this every event past the threshold starts another
	 * POST for the same video.
	 *
	 * A set rather than one id, because two saves really can overlap: if the
	 * first request stalls, the member can switch videos and finish the next one
	 * while it is still pending. With a single slot the stalled request's
	 * cleanup would clear the second video's guard and let duplicates through.
	 */
	const saving = new SvelteSet<string>();

	// Where to drop a member who hasn't picked anything yet: the welcome video
	// while it is unwatched — it is the one video that assumes nothing — then
	// the first thing they haven't finished, and finally the top of the path for
	// someone already through it.
	function defaultSelection(): string {
		const welcome = WAYFINDER_VIDEOS.find((v) => v.id === WELCOME_VIDEO_ID);
		const next =
			(welcome && !wayfinder.hasWatched(welcome.id) ? welcome : undefined) ??
			WAYFINDER_VIDEOS.find((v) => !wayfinder.hasWatched(v.id)) ??
			WAYFINDER_VIDEOS[0];
		return next?.id ?? '';
	}

	let selectedId = $state<string>(defaultSelection());
	// Set the moment the member clicks anything in the list. Until then the
	// selection is ours to revise — which matters because the initial guess is
	// made before `wayfinder.load()` has come back.
	let pickedByMember = false;

	const tags = wayfinderTags();
	const selected = $derived(
		WAYFINDER_VIDEOS.find((v) => v.id === selectedId) ?? WAYFINDER_VIDEOS[0]
	);
	const visible = $derived(
		activeTag ? WAYFINDER_VIDEOS.filter((v) => v.tags.includes(activeTag!)) : WAYFINDER_VIDEOS
	);

	// Progress ring geometry — a 44px circle with a 4px stroke.
	const RADIUS = 20;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
	const dashOffset = $derived(CIRCUMFERENCE * (1 - wayfinder.percent / 100));

	function select(video: WayfinderVideo) {
		pickedByMember = true;
		if (video.id === selectedId) return;
		selectedId = video.id;
		justCompletedId = null;
		// Changing a <video>'s src attribute re-runs the media load algorithm on
		// its own, so the player resets without our help. All that's left is to
		// bring it back into view on narrow screens, where the list sits
		// underneath the player.
		videoEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}

	async function markWatched(video: WayfinderVideo) {
		if (wayfinder.hasWatched(video.id) || saving.has(video.id)) return;
		saving.add(video.id);
		try {
			await wayfinder.markWatched(video.id);
			justCompletedId = video.id;
		} finally {
			// Only this video's guard — never a blanket clear, which is what would
			// release a sibling request that is still in flight.
			saving.delete(video.id);
		}
	}

	function handleTimeUpdate() {
		if (!videoEl || !selected) return;
		const { currentTime, duration } = videoEl;
		if (!duration || !Number.isFinite(duration)) return;
		if (currentTime / duration >= WATCHED_THRESHOLD) markWatched(selected);
	}

	function retryLoad() {
		failedId = null;
		videoEl?.load();
	}

	// Safety net: if the member plays straight to the end, mark it regardless of
	// how the threshold sampling landed.
	function handleEnded() {
		if (selected) markWatched(selected);
	}

	onMount(async () => {
		// Progress arrives after the first render, so revise the opening
		// selection once it lands — unless the member has already chosen for
		// themselves. Deliberately a one-shot rather than an $effect: an effect
		// would also re-run when a video is marked watched, yanking the player
		// to the next item while the member is still in the last 10% of this one.
		await wayfinder.load();
		if (!pickedByMember) selectedId = defaultSelection();
	});
</script>

{#snippet filterPill(label: string, active: boolean, onclick: () => void)}
	<button
		type="button"
		{onclick}
		aria-pressed={active}
		class="inline-flex min-h-10 items-center rounded-full border px-3.5 text-[13px] transition-colors {active
			? 'border-ecohubs-dark bg-ecohubs-dark text-white'
			: 'border-stone-300 bg-white text-stone-800 hover:border-ecohubs-dark'}"
	>
		{label}
	</button>
{/snippet}

<div class="flex flex-col gap-5">
	<!-- How far through the videos the member is -->
	<div class="card flex items-center gap-4 p-4 sm:p-5">
		<div class="relative h-11 w-11 shrink-0" title={`${wayfinder.percent}% of the videos watched`}>
			<svg viewBox="0 0 44 44" class="h-11 w-11 -rotate-90" aria-hidden="true">
				<circle
					cx="22"
					cy="22"
					r={RADIUS}
					fill="none"
					stroke="currentColor"
					stroke-width="4"
					class="text-stone-200"
				/>
				<circle
					cx="22"
					cy="22"
					r={RADIUS}
					fill="none"
					stroke="currentColor"
					stroke-width="4"
					stroke-linecap="round"
					stroke-dasharray={CIRCUMFERENCE}
					stroke-dashoffset={dashOffset}
					class="text-ecohubs-primary transition-[stroke-dashoffset] duration-700 ease-out"
				/>
			</svg>
			<span
				class="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-medium text-ecohubs-text"
			>
				{wayfinder.percent}%
			</span>
		</div>
		<div class="min-w-0">
			<p class="font-medium text-ecohubs-text">
				{wayfinder.watchedCount} of {wayfinder.total} videos watched
			</p>
			<p class="text-sm text-stone-500">
				{wayfinder.isComplete
					? 'You have watched them all.'
					: `${wayfinder.unwatchedCount} to go. A video counts once you are 90% of the way through.`}
			</p>
		</div>
	</div>

	<div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
		<!-- Player and details -->
		<div class="flex min-w-0 flex-col gap-4">
			{#if selected}
				<div class="relative overflow-hidden rounded-2xl border border-stone-200 bg-ecohubs-deep">
					<!-- svelte-ignore a11y_media_has_caption -->
					<video
						bind:this={videoEl}
						src={selected.src}
						controls
						preload="metadata"
						playsinline
						class="aspect-video w-full scroll-mt-24 bg-ecohubs-deep"
						ontimeupdate={handleTimeUpdate}
						onended={handleEnded}
						onerror={() => (failedId = selected.id)}
					></video>
					{#if failedId === selected.id}
						<div
							role="alert"
							class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ecohubs-deep p-6 text-center"
						>
							<Icon icon="tabler:video-off" class="h-8 w-8 text-ecohubs-light" />
							<p class="text-sm text-ecohubs-ivory">This video didn't load.</p>
							<button
								type="button"
								onclick={retryLoad}
								class="inline-flex min-h-10 items-center rounded-full border border-ecohubs-ivory/40 px-4 text-sm text-ecohubs-ivory transition-colors hover:border-ecohubs-ivory"
							>
								Try again
							</button>
						</div>
					{/if}
				</div>

				<div class="flex flex-col gap-2">
					<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
						<h2 class="font-serif text-xl font-medium text-ecohubs-text">{selected.title}</h2>
						{#if wayfinder.hasWatched(selected.id)}
							<span class="tag gap-1 bg-emerald-100 text-ecohubs-dark">
								<Icon icon="tabler:circle-check" class="h-3.5 w-3.5" />
								{justCompletedId === selected.id ? 'Just finished' : 'Watched'}
							</span>
						{/if}
					</div>
					<p class="text-[15px] leading-relaxed text-stone-600">{selected.description}</p>
					<div class="flex flex-wrap items-center gap-1.5 text-[13px] text-stone-500">
						<Icon icon="tabler:clock" class="h-3.5 w-3.5" />
						<span class="font-mono">{formatDuration(selected.durationSeconds)}</span>
						{#each selected.tags as tag (tag)}
							<span class="tag bg-stone-100 text-stone-600">{tag}</span>
						{/each}
					</div>
				</div>
			{/if}
		</div>

		<!-- The list of videos -->
		<aside class="card overflow-hidden" aria-label="Videos">
			<div class="flex flex-wrap gap-1.5 border-b border-stone-100 p-3">
				{@render filterPill('All', activeTag === null, () => (activeTag = null))}
				{#each tags as tag (tag)}
					{@render filterPill(
						tag,
						activeTag === tag,
						() => (activeTag = activeTag === tag ? null : tag)
					)}
				{/each}
			</div>

			<div class="flex flex-col gap-1 p-2">
				{#each visible as video (video.id)}
					{@const watched = wayfinder.hasWatched(video.id)}
					<button
						type="button"
						onclick={() => select(video)}
						aria-current={video.id === selectedId ? 'true' : undefined}
						class="flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors {video.id ===
						selectedId
							? 'bg-ecohubs-ivory'
							: 'hover:bg-stone-50'}"
					>
						<span class="mt-0.5 shrink-0">
							{#if watched}
								<Icon icon="tabler:circle-check-filled" class="h-5 w-5 text-ecohubs-primary" />
							{:else}
								<Icon icon="tabler:circle" class="h-5 w-5 text-stone-300" />
							{/if}
						</span>
						<span class="min-w-0 flex-1">
							<span
								class="block text-sm font-medium {video.id === selectedId
									? 'text-ecohubs-dark'
									: watched
										? 'text-stone-600'
										: 'text-ecohubs-text'}"
							>
								{video.title}
							</span>
							<span class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
								<span class="font-mono">{formatDuration(video.durationSeconds)}</span>
								{#each video.tags as tag (tag)}
									<span class="rounded-full bg-stone-100 px-1.5 py-0.5">{tag}</span>
								{/each}
							</span>
						</span>
					</button>
				{/each}

				{#if visible.length === 0}
					<p class="p-3 text-sm text-stone-500">Nothing tagged “{activeTag}” yet.</p>
				{/if}
			</div>
		</aside>
	</div>
</div>
