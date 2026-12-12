<script lang="ts">
	import Voting from '$lib/apps/voting/Voting.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Votes · ecohubsOS</title></svelte:head>

<PageHeader kicker="Votes" title="Votes" intro="Open proposals, and how past ones were decided." />
<Voting />
