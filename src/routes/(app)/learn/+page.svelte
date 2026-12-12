<script lang="ts">
	import Wayfinder from '$lib/apps/wayfinder/Wayfinder.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Learn · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="Learn"
	title="Learn"
	intro="Short videos that show how EcoHubs works. Watching one earns XP and ECO."
/>
<Wayfinder />
