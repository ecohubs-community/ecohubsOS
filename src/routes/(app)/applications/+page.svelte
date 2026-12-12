<script lang="ts">
	import MembershipManager from '$lib/apps/membership-manager/MembershipManager.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Applications · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="Applications"
	title="Applications"
	intro="People asking to join, and the vote on each."
/>
<MembershipManager />
