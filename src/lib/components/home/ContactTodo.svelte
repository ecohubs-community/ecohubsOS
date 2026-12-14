<script lang="ts">
	import { resolve } from '$app/paths';
	import Avatar from '$lib/components/members/Avatar.svelte';
	import { firstName, initials } from '$lib/members';
	import type { Todo, ContactTodoDetail } from '$lib/todo';

	let { item, contact }: { item: Todo; contact: ContactTodoDetail } = $props();

	const first = $derived(firstName(contact.requester.name));

	let answer = $state<'accepted' | 'declined' | null>(null);
	let busy = $state(false);
	let problem = $state<string | null>(null);

	async function reply(action: 'accept' | 'decline') {
		busy = true;
		problem = null;
		try {
			const res = await fetch(`/api/contact-requests/${contact.requestId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action })
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				problem = data.message ?? 'That didn’t work. Try again in a moment.';
				return;
			}
			answer = action === 'accept' ? 'accepted' : 'declined';
		} catch {
			problem = 'That didn’t work. Check your connection and try again.';
		} finally {
			busy = false;
		}
	}
</script>

<li class="px-6 py-5">
	<p class="font-mono text-[11px] tracking-[0.12em] text-emerald-700 uppercase">{item.kicker}</p>
	<div class="mt-3 flex items-center gap-3.5">
		<Avatar initials={initials(contact.requester.name)} src={contact.requester.avatar} />
		<div class="flex min-w-0 flex-col gap-0.5">
			<p class="text-[16.5px] leading-snug font-semibold">{item.title}</p>
			<p class="text-sm text-stone-600">
				{#if contact.requester.meta}{`${contact.requester.meta} · `}{/if}<a
					href={resolve('/(app)/members/[id]', { id: contact.requester.id })}
					class="link">See {first}’s profile</a
				>
			</p>
		</div>
	</div>
	<p
		class="mt-3.5 rounded-xl bg-[#f5f2ea] px-4 py-3 font-story text-[15.5px] leading-relaxed whitespace-pre-line text-stone-800 italic"
	>
		“{contact.note}”
	</p>

	{#if answer}
		<p
			role="status"
			class="mt-4 rounded-xl px-3.5 py-3 text-[14.5px] leading-normal {answer === 'accepted'
				? 'bg-emerald-50 text-ecohubs-dark'
				: 'bg-stone-100 text-stone-700'}"
		>
			{answer === 'accepted'
				? `Accepted. ${first} got an email and can now see your contact details.`
				: 'Declined. The request is closed.'}
			<a href="{resolve('/(app)/profile')}?tab=contact" class="link">Sharing with</a> lists everyone who
			can see them.
		</p>
	{:else}
		<div class="mt-4 flex flex-wrap items-center gap-2.5">
			<button
				type="button"
				class="btn-primary min-h-[46px]"
				disabled={busy}
				onclick={() => reply('accept')}>Accept</button
			>
			<button
				type="button"
				class="btn-secondary min-h-[46px]"
				disabled={busy}
				onclick={() => reply('decline')}>Decline</button
			>
			<span class="flex-[1_1_240px] text-[13px] leading-snug text-stone-600">
				If you accept, {first} sees your details and gets an email. If you decline, {first} isn’t told,
				and it counts as one of their three requests.
			</span>
		</div>
		{#if problem}
			<p role="alert" class="mt-3 text-[13.5px] text-rose-800">{problem}</p>
		{/if}
	{/if}
</li>
