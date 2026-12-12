<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import Icon from '@iconify/svelte';
	import MANIFESTO from '$lib/manifesto.md?raw';

	// The manifesto is trusted, fixed content shipped with the app, so a
	// full markdown engine + DOM sanitiser is overkill (and DOMPurify
	// breaks under SSR). We split on blank lines and treat each block as
	// a heading or paragraph based on a leading `#`.
	type Block = { kind: 'h1' | 'h2' | 'p'; text: string };
	const blocks: Block[] = MANIFESTO.split(/\n{2,}/)
		.map((b) => b.trim())
		.filter(Boolean)
		.map((b) => {
			if (b.startsWith('# ')) return { kind: 'h1', text: b.slice(2).trim() };
			if (b.startsWith('## ')) return { kind: 'h2', text: b.slice(3).trim() };
			return { kind: 'p', text: b };
		});

	let {
		signed = false,
		onSigned
	}: {
		signed?: boolean;
		onSigned: () => void;
	} = $props();

	const HOLD_DURATION_MS = 4000;

	let endSentinel = $state<HTMLDivElement | null>(null);
	let scrolledToEnd = $state(false);
	let pressing = $state(false);
	let progress = $state(0);

	let pressStart = 0;
	let rafId: number | null = null;
	let cancelTimer: ReturnType<typeof setTimeout> | null = null;
	let observer: IntersectionObserver | null = null;

	function startPress() {
		if (signed || !scrolledToEnd) return;
		pressing = true;
		pressStart = performance.now();
		const tick = () => {
			if (!pressing) return;
			const elapsed = performance.now() - pressStart;
			progress = Math.min(1, elapsed / HOLD_DURATION_MS);
			if (progress >= 1) {
				pressing = false;
				progress = 1;
				onSigned();
				return;
			}
			rafId = requestAnimationFrame(tick);
		};
		rafId = requestAnimationFrame(tick);
	}

	function endPress() {
		if (!pressing) return;
		pressing = false;
		if (rafId !== null) {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
		// Smoothly reset the progress bar so a release midway through
		// doesn't leave the ring stuck at a partial value.
		if (cancelTimer) clearTimeout(cancelTimer);
		cancelTimer = setTimeout(() => {
			progress = 0;
			cancelTimer = null;
		}, 150);
	}

	onMount(() => {
		// Watch a sentinel placed after the last paragraph. Whichever
		// container is doing the scrolling (the inner manifesto card or
		// the wizard's outer content area), the sentinel comes into view
		// only when the user has actually reached the bottom of the
		// manifesto text — which is the signal we want.
		if (!endSentinel) return;
		observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) {
						scrolledToEnd = true;
						observer?.disconnect();
						observer = null;
						break;
					}
				}
			},
			// rootMargin lets us trip slightly before the sentinel is
			// fully on-screen, so the user doesn't have to over-scroll.
			{ threshold: 0, rootMargin: '0px 0px -16px 0px' }
		);
		observer.observe(endSentinel);
	});

	onDestroy(() => {
		if (rafId !== null) cancelAnimationFrame(rafId);
		if (cancelTimer) clearTimeout(cancelTimer);
		observer?.disconnect();
	});

	let signDisabled = $derived(!scrolledToEnd && !signed);
</script>

<div>
	<!-- The manifesto scrolls in its own box so the sign button stays in
	     reach. The sentinel at the end unlocks signing once it scrolls into
	     view. It takes focus so keyboard readers can scroll it too. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="h-[22rem] overflow-y-auto rounded-2xl bg-ecohubs-ivory px-5 py-5 text-[15px] leading-relaxed text-stone-700 sm:h-[24rem] sm:px-6 sm:py-6"
		tabindex="0"
		role="region"
		aria-label="The EcoHubs Manifesto"
	>
		{#each blocks as block, i (i)}
			{#if block.kind === 'h1'}
				<h3 class="mb-4 font-serif text-2xl leading-tight font-medium text-ecohubs-text">
					{block.text}
				</h3>
			{:else if block.kind === 'h2'}
				<h4 class="mt-6 mb-2 font-serif text-lg leading-snug font-medium text-ecohubs-text">
					{block.text}
				</h4>
			{:else}
				<p class="my-3">{block.text}</p>
			{/if}
		{/each}
		<div bind:this={endSentinel} aria-hidden="true" class="h-px w-full"></div>
	</div>

	<div class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
		{#if signed}
			<span
				class="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-5 py-2.5 text-sm font-medium text-ecohubs-dark"
			>
				<Icon icon="tabler:circle-check" class="h-5 w-5" />
				Manifesto signed
			</span>
		{:else}
			<button
				type="button"
				disabled={signDisabled}
				aria-describedby="manifesto-sign-hint"
				onpointerdown={startPress}
				onpointerup={endPress}
				onpointerleave={endPress}
				onpointercancel={endPress}
				oncontextmenu={(e) => e.preventDefault()}
				onkeydown={(e) => {
					if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
						e.preventDefault();
						startPress();
					}
				}}
				onkeyup={(e) => {
					if (e.key === ' ' || e.key === 'Enter') endPress();
				}}
				onblur={endPress}
				class="btn-primary relative overflow-hidden px-6 py-3 text-[15px] select-none"
			>
				<!-- Fills left to right while the button is held. -->
				<span
					class="pointer-events-none absolute inset-y-0 left-0 bg-ecohubs-primary/60 transition-[width]"
					style:width="{progress * 100}%"
					style:transition-duration={pressing ? '0ms' : '180ms'}
				></span>
				<span class="relative flex items-center gap-2">
					<Icon icon="tabler:writing-sign" class="h-5 w-5" />
					{pressing ? 'Keep holding…' : 'Press and hold to sign'}
				</span>
			</button>
		{/if}
		<a
			href="https://ecohubs.community/about/manifesto"
			target="_blank"
			rel="noopener noreferrer"
			class="link text-sm">Read it on ecohubs.community, with the PDF</a
		>
	</div>
	{#if !signed}
		<p id="manifesto-sign-hint" class="mt-3 text-sm text-stone-500">
			{signDisabled
				? 'Scroll to the end of the manifesto to unlock signing.'
				: 'Keep pressing for four seconds to sign.'}
		</p>
	{/if}
</div>
