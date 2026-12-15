<!--
	Putting some of your own ECO on a task: pick an amount, see what you would
	have left, press Boost. Nothing is sent before the second press.
-->
<script lang="ts">
	import { POLICY } from '$lib/policy';

	let {
		eco,
		busy = false,
		onboost
	}: {
		/** The viewer's balance. */
		eco: number;
		busy?: boolean;
		/** Sends the boost. Resolves true when it went through. */
		onboost: (body: { eco: number; key: string }) => Promise<boolean>;
	} = $props();

	const uid = $props.id();
	const { amounts } = POLICY.boosts;
	const smallest = Math.min(...amounts);

	const balance = $derived(
		`You have ${eco}.` + (eco < smallest ? ` The smallest boost is ${smallest} ECO.` : '')
	);

	let choice = $state<number | null>(null);
	// The balance may have dropped since the press (a refresh, another tab).
	const picked = $derived(choice !== null && choice <= eco ? choice : null);

	// One key per amount until that boost went through: pressing Boost again
	// after a lost answer must not take the ECO twice. Nothing renders from it.
	const keys: Record<number, string> = {};

	async function boost() {
		if (picked === null) return;
		const amount = picked;
		keys[amount] ??= crypto.randomUUID();
		if (await onboost({ eco: amount, key: keys[amount] })) {
			delete keys[amount];
			choice = null;
		}
	}
</script>

<div class="flex flex-col gap-2.5 border-t border-stone-100 pt-3.5">
	<p id="{uid}-label" class="text-[13.5px] leading-normal text-stone-600">
		<strong class="font-semibold text-ecohubs-text">Boost this task</strong> with your own ECO.
		{balance}
	</p>
	{#if eco >= smallest}
		<div role="group" aria-labelledby="{uid}-label" class="flex flex-wrap gap-2">
			{#each amounts as amount (amount)}
				<button
					type="button"
					aria-label="{amount} ECO"
					aria-pressed={picked === amount}
					disabled={busy || amount > eco}
					onclick={() => (choice = picked === amount ? null : amount)}
					class="h-10 min-w-16 rounded-full border px-3.5 font-mono text-[13px] disabled:cursor-not-allowed disabled:opacity-45 {picked ===
					amount
						? 'border-amber-700 bg-amber-50 text-amber-900'
						: 'border-stone-300 bg-white text-stone-700 enabled:hover:border-amber-700'}"
					>+{amount}</button
				>
			{/each}
		</div>
		<!-- The line stays on the page while empty, or a screen reader would not announce it. -->
		<div class={['flex items-center justify-between gap-3', picked === null && '-mt-2.5']}>
			<p class="text-[13px] text-stone-600" aria-live="polite">
				{picked === null ? '' : `${eco - picked} ECO left after`}
			</p>
			{#if picked !== null}
				<button
					type="button"
					class="h-10 rounded-full border border-amber-700 bg-amber-700 px-5 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50"
					disabled={busy}
					onclick={boost}>Boost</button
				>
			{/if}
		</div>
	{/if}
</div>
