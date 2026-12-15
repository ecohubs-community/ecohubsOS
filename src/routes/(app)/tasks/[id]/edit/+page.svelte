<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import TaskForm from '$lib/components/tasks/TaskForm.svelte';
	import { toast } from '$lib/toast.svelte';

	let { data } = $props();

	async function save(payload: Record<string, unknown>) {
		try {
			const res = await fetch(`/api/tasks/${encodeURIComponent(data.task.id)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const json = await res.json().catch(() => ({}));
			if (!res.ok) {
				toast.error(json.message ?? 'That did not work. Try again.');
				return json.fields ?? {};
			}
			toast.success('Saved.');
			await goto(resolve('/(app)/tasks/[id]', { id: data.task.id }));
			return null;
		} catch {
			toast.error('That did not go through. Check your connection and try again.');
			return {};
		}
	}
</script>

<svelte:head><title>Edit · {data.task.title} · ecohubsOS</title></svelte:head>

<nav aria-label="Breadcrumb" class="mb-5 text-sm text-stone-600">
	<a href={resolve('/(app)/tasks')} class="hover:text-ecohubs-dark">Tasks</a> /
	<a href={resolve('/(app)/tasks/[id]', { id: data.task.id })} class="hover:text-ecohubs-dark"
		>{data.task.title}</a
	> / Edit
</nav>

<header class="mb-6 max-w-[720px]">
	<p class="kicker mb-3">Edit task</p>
	<h1 class="font-serif text-[2.4rem] leading-tight font-medium">{data.task.title}</h1>
</header>

<TaskForm
	mode="edit"
	initial={data.task}
	sizeLocked={data.sizeLocked}
	audienceCounts={data.audienceCounts}
	cancelTaskId={data.task.id}
	onsave={save}
/>
