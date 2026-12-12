<script lang="ts">
	import RewardsGrant from '$lib/apps/rewards/RewardsGrant.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Grant rewards · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="EcoHubs Organization"
	title="Grant rewards"
	intro="Give XP and ECO to a member for work they finished."
/>
<RewardsGrant />
