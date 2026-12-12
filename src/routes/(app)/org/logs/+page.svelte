<script lang="ts">
	import AdminLogs from '$lib/apps/admin-logs/AdminLogs.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>System logs · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="EcoHubs Organization · Admins"
	title="System logs"
	intro="Errors and events from the server, newest first."
/>
<AdminLogs />
