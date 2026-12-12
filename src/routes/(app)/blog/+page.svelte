<script lang="ts">
	import BlogManager from '$lib/apps/blog-manager/BlogManager.svelte';
	import PageHeader from '$lib/components/shell/PageHeader.svelte';
</script>

<svelte:head><title>Blog · ecohubsOS</title></svelte:head>

<PageHeader
	kicker="Your tools"
	title="Blog"
	intro="Drafts from Ghost, and the vote that publishes each one."
/>
<BlogManager />
