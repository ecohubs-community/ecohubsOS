<script lang="ts">
	import MemberOnboarding from '$lib/apps/member-onboarding/MemberOnboarding.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Member onboarding · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="EcoHubs Organization"
	title="Member onboarding"
	intro="Everyone from the day they're accepted until they're settled in. Cards move by themselves when people log in and finish steps. Reminders and buddy calls are yours."
/>
<MemberOnboarding />
