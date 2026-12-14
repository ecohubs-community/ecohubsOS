<script lang="ts">
	import { resolve } from '$app/paths';

	let { class: className = 'btn-secondary min-h-11' }: { class?: string } = $props();

	// The directory, searched for stewards. There is no stewards page; the
	// search covers roles, so this lists them.
	const href = `${resolve('/members')}?q=steward`;
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() above; the rule can't follow the query string -->
<a {href} class={className}>See who the stewards are</a>
