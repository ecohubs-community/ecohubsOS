<script lang="ts">
	// Always shown next to the member's name, so the picture itself is decorative.
	let {
		initials,
		src = null,
		size = 'md'
	}: {
		initials: string;
		src?: string | null;
		size?: 'xs' | 'sm' | 'md' | 'lg';
	} = $props();

	const sizeClass = $derived(
		{
			xs: 'h-[30px] w-[30px] text-xs',
			sm: 'h-10 w-10 text-[15px]',
			md: 'h-[52px] w-[52px] text-[19px]',
			lg: 'h-[72px] w-[72px] text-[26px] sm:h-[104px] sm:w-[104px] sm:text-4xl'
		}[size]
	);
</script>

{#if src}
	<img {src} alt="" class="shrink-0 rounded-full object-cover {sizeClass}" />
{:else}
	<span
		aria-hidden="true"
		class="flex shrink-0 items-center justify-center rounded-full bg-emerald-50 font-serif font-medium text-ecohubs-dark {sizeClass}"
		>{initials}</span
	>
{/if}
