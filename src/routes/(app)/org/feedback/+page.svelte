<script lang="ts">
	import FeedbackAdmin from '$lib/apps/feedback-admin/FeedbackAdmin.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Feedback inbox · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="EcoHubs Organization · Admins"
	title="Feedback inbox"
	intro="What members sent through the feedback form."
/>
<FeedbackAdmin />
