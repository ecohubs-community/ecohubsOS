<script lang="ts">
	import Icon from '@iconify/svelte';
	import { fly, scale } from 'svelte/transition';
	import { flip } from 'svelte/animate';
	import { toast, type ToastVariant } from '$lib/toast.svelte';

	/** Icon and color per variant. One place, so toasts stay recognizable. */
	const STYLES: Record<ToastVariant, { icon: string; tint: string; fg: string }> = {
		info: {
			icon: 'tabler:info-circle',
			tint: 'bg-stone-100',
			fg: 'text-stone-600'
		},
		success: {
			icon: 'tabler:circle-check',
			tint: 'bg-emerald-100',
			fg: 'text-ecohubs-primary'
		},
		reward: {
			icon: 'tabler:sparkles',
			tint: 'bg-amber-100',
			fg: 'text-ecohubs-accent'
		},
		error: {
			icon: 'tabler:alert-triangle',
			tint: 'bg-rose-100',
			fg: 'text-rose-700'
		}
	};
</script>

<!--
	Toast stack. Fixed above everything, but `pointer-events-none` on the column
	so it never swallows a click meant for the page underneath — only the
	toasts themselves take input.

	Placed below the 4rem top bar so a toast never covers the account menu.

	`aria-live="polite"` rather than assertive: a toast reports something that
	already happened, so it should wait its turn rather than cut across whatever
	the member is reading.
-->
<div
	class="pointer-events-none fixed top-20 right-4 z-[100] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
	role="status"
	aria-live="polite"
>
	{#each toast.toasts as t (t.id)}
		{@const style = STYLES[t.variant]}
		<div
			animate:flip={{ duration: 250 }}
			in:fly={{ x: 24, duration: 220 }}
			out:scale={{ start: 0.94, duration: 160 }}
			class="pointer-events-auto flex items-start gap-3 rounded-2xl border border-stone-200 bg-white p-3 shadow-[0_18px_40px_-18px_rgba(28,25,23,0.25)]"
		>
			<span
				class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full {style.tint} {style.fg}"
			>
				<Icon icon={t.icon ?? style.icon} class="h-5 w-5" />
			</span>

			<div class="min-w-0 flex-1 pt-0.5">
				<p class="text-sm font-medium text-ecohubs-text">{t.title}</p>
				{#if t.message}
					<p class="mt-0.5 text-xs leading-relaxed text-stone-600">{t.message}</p>
				{/if}
			</div>

			<button
				type="button"
				onclick={() => toast.dismiss(t.id)}
				aria-label="Dismiss notification"
				class="-m-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
			>
				<Icon icon="tabler:x" class="h-4 w-4" />
			</button>
		</div>
	{/each}
</div>
