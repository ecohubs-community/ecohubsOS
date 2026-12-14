<script lang="ts">
	import type { Todo } from '$lib/todo';
	import ContactTodo from './ContactTodo.svelte';

	let {
		items,
		loading = false,
		empty = 'Nothing is waiting on you.',
		oncontactanswer = () => {}
	}: {
		items: Todo[];
		loading?: boolean;
		empty?: string;
		oncontactanswer?: (requestId: string, first: string, accepted: boolean) => void;
	} = $props();
</script>

{#if loading}
	<div class="card px-6 py-8 text-sm text-stone-500" aria-busy="true">Loading…</div>
{:else if items.length === 0}
	<div class="card px-6 py-8">
		<p class="font-story text-lg text-ecohubs-dark">{empty}</p>
	</div>
{:else}
	<ul class="card divide-y divide-stone-100 overflow-hidden">
		{#each items as item (item.id)}
			{#if item.contact}
				{@const requestId = item.contact.requestId}
				<ContactTodo
					{item}
					contact={item.contact}
					onanswer={(first, accepted) => oncontactanswer(requestId, first, accepted)}
				/>
			{:else}
				<li class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-5">
					<div class="min-w-0 flex-1">
						<p
							class="mb-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] tracking-[0.12em] uppercase {item.urgent
								? 'text-amber-800'
								: 'text-stone-500'}"
						>
							{item.kicker}
							{#if item.adminOnly}
								<span class="tag bg-amber-100 tracking-normal text-amber-900 normal-case"
									>Admin</span
								>
							{/if}
						</p>
						<p class="text-[16.5px] leading-snug font-semibold">{item.title}</p>
						<p class="mt-1 text-[14.5px] leading-relaxed text-stone-600">{item.detail}</p>
					</div>
					<a href={item.href} class={item.urgent ? 'btn-primary' : 'btn-secondary'}>{item.action}</a
					>
				</li>
			{/if}
		{/each}
	</ul>
{/if}
