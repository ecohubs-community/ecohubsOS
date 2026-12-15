<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import TaskForm from '$lib/components/tasks/TaskForm.svelte';
	import { toast } from '$lib/toast.svelte';

	let { data } = $props();

	async function save(payload: Record<string, unknown>) {
		try {
			const res = await fetch('/api/tasks', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const json = await res.json().catch(() => ({}));
			if (!res.ok) {
				toast.error(json.message ?? 'That did not work. Try again.');
				return json.fields ?? {};
			}
			toast.success('Posted. It is on the list now.');
			await goto(resolve('/(app)/tasks/[id]', { id: json.taskIds[0] }));
			return null;
		} catch {
			toast.error('That did not go through. Check your connection and try again.');
			return {};
		}
	}
</script>

<svelte:head><title>New task · ecohubsOS</title></svelte:head>

<nav aria-label="Breadcrumb" class="mb-5 text-sm text-stone-600">
	<a href={resolve('/(app)/tasks')} class="hover:text-ecohubs-dark">Tasks</a> / New task
</nav>

<header class="mb-6 max-w-[720px]">
	<p class="kicker mb-3">New task</p>
	<h1 class="font-serif text-[2.4rem] leading-tight font-medium">
		What needs <span class="story">doing?</span>
	</h1>
	<p class="mt-2.5 text-base leading-relaxed text-stone-600">
		Describe it so someone who has never done it could start today.
	</p>
</header>

<TaskForm canPostSteps={data.canPostSteps} audienceCounts={data.audienceCounts} onsave={save} />
