<script lang="ts">
	import MyProfile from '$lib/apps/my-profile/MyProfile.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Your profile · ecohubsOS</title></svelte:head>

<PageHeader kicker="Your account" title="Your profile" intro="What other members see about you." />
<MyProfile />
