<!--
	The first-visit help card. "Got it" hides it for good on this browser; it is
	only help, so it lives in localStorage rather than on the account.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { POLICY } from '$lib/policy';

	const KEY = 'ecohubs.tasks.help-dismissed';

	// Hidden until the browser says it was never dismissed, so it never flashes.
	let show = $state(false);

	onMount(() => {
		try {
			show = localStorage.getItem(KEY) !== '1';
		} catch {
			show = true;
		}
	});

	function dismiss() {
		show = false;
		try {
			localStorage.setItem(KEY, '1');
		} catch {
			// Private mode: it just comes back next time.
		}
	}
</script>

{#if show}
	<section
		aria-labelledby="how-tasks-work"
		class="flex flex-col gap-[18px] rounded-3xl bg-ecohubs-ivory px-7 py-6"
	>
		<div class="flex items-baseline justify-between gap-4">
			<h2 id="how-tasks-work" class="font-serif text-[22px] font-medium">How tasks work</h2>
			<button type="button" class="link text-sm" onclick={dismiss}>Got it</button>
		</div>
		<ol class="grid gap-5 sm:grid-cols-3">
			<li class="flex gap-3.5">
				<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" class="flex-none"
					><rect x="6" y="8" width="32" height="28" rx="6" fill="#fff"></rect><rect
						x="11"
						y="14"
						width="16"
						height="3"
						rx="1.5"
						fill="#059669"
					></rect><rect x="11" y="21" width="22" height="3" rx="1.5" fill="#d6d3d1"></rect><rect
						x="11"
						y="27"
						width="12"
						height="3"
						rx="1.5"
						fill="#d6d3d1"
					></rect></svg
				>
				<div>
					<p class="text-[15px] font-semibold">1. Pick a task</p>
					<p class="mt-1 text-sm leading-normal text-stone-600">
						Anything under For you is free and yours to start.
					</p>
				</div>
			</li>
			<li class="flex gap-3.5">
				<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" class="flex-none"
					><circle cx="22" cy="22" r="16" fill="#fff"></circle><path
						d="M22 13v9l6 4"
						fill="none"
						stroke="#059669"
						stroke-width="3"
						stroke-linecap="round"
					></path></svg
				>
				<div>
					<p class="text-[15px] font-semibold">2. Do it</p>
					<p class="mt-1 text-sm leading-normal text-stone-600">
						You have {POLICY.tasks.daysToFinish} days. Finish in time and you get {POLICY.tasks
							.onTimeBonus * 100}% more.
					</p>
				</div>
			</li>
			<li class="flex gap-3.5">
				<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" class="flex-none"
					><rect x="7" y="11" width="30" height="22" rx="5" fill="#fff"></rect><circle
						cx="22"
						cy="22"
						r="6"
						fill="none"
						stroke="#059669"
						stroke-width="3"
					></circle><rect x="15" y="7" width="14" height="6" rx="2" fill="#fff"></rect></svg
				>
				<div>
					<p class="text-[15px] font-semibold">3. Show what you did</p>
					<p class="mt-1 text-sm leading-normal text-stone-600">
						A few words and a photo or link. Someone checks it, and you're paid.
					</p>
				</div>
			</li>
		</ol>
	</section>
{/if}
