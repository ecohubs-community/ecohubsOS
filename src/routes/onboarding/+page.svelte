<script lang="ts">
	import OnboardingWizard from '$lib/components/OnboardingWizard.svelte';
	import { auth } from '$lib/auth.svelte';

	let { data } = $props();

	// Initialize auth store with server data so inline components
	// (e.g. the profile step) can read the member's name and avatar.
	$effect(() => {
		if (data.user) {
			auth.setUser(data.user);
		}
	});
</script>

<svelte:head>
	<title>Setting up your membership — ecohubsOS</title>
	<meta name="description" content="Set up your EcoHubs membership in ecohubsOS." />
</svelte:head>

<!-- The wizard brings its own frame (wordmark bar and h1), because the bar
     shows which step the member is on. -->
<OnboardingWizard serverProgress={data.onboardingProgress} userName={data.user.name} />
