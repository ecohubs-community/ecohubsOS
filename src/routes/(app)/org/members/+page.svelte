<script lang="ts">
	import Members from '$lib/apps/members/Members.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Manage members · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="EcoHubs Organization · Admins"
	title="Manage members"
	intro="Everyone with an ecohubsOS account, plus people who were accepted and haven't logged in yet."
/>
<Members />
