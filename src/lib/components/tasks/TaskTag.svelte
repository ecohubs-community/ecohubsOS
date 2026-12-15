<script lang="ts">
	import type { Tag } from '$lib/tasks/words';

	let { tag }: { tag: Tag } = $props();

	const TONE = {
		dark: 'bg-ecohubs-dark text-white',
		green: 'bg-emerald-100 text-ecohubs-dark',
		amber: 'bg-amber-100 text-amber-900',
		grey: 'bg-stone-200 text-stone-700'
	} as const;
</script>

<span class="tag {TONE[tag.tone]}">{tag.label}</span>
