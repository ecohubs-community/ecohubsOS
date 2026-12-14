<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import StewardsLink from './StewardsLink.svelte';
	import { CONTACT_LIMITS, type AskState } from '$lib/contact';
	import { formatDay } from '$lib/members';

	interface Channel {
		kind: string;
		label: string;
		value: string;
		href?: string;
		action: string;
	}

	type Contact =
		| { kind: 'details'; channels: Channel[]; acceptedAt: string | null }
		| {
				kind: 'request';
				state: AskState;
				openRequest: { id: string; createdAt: string; expiresAt: string } | null;
		  }
		| { kind: 'none' };

	let {
		contact,
		first,
		ownerId,
		selfNote = null
	}: {
		contact: Contact;
		first: string;
		ownerId: string;
		/** On your own profile: who sees these details. */
		selfNote?: string | null;
	} = $props();

	let formOpen = $state(false);
	let note = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);
	let copied = $state(false);

	const title = $derived(
		contact.kind === 'details'
			? `How to reach ${first}`
			: contact.kind === 'request'
				? 'Contact details on request'
				: 'Contact'
	);

	async function post(url: string, body: unknown): Promise<boolean> {
		busy = true;
		problem = null;
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				problem = data.message ?? 'That didn’t work. Try again in a moment.';
				return false;
			}
			await invalidateAll();
			return true;
		} catch {
			problem = 'That didn’t work. Check your connection and try again.';
			return false;
		} finally {
			busy = false;
		}
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (await post('/api/contact-requests', { receiverId: ownerId, note })) {
			formOpen = false;
			note = '';
		}
	}

	async function withdraw(id: string) {
		await post(`/api/contact-requests/${id}`, { action: 'withdraw' });
	}

	async function copy(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			problem = 'Copying didn’t work. Select the username and copy it yourself.';
		}
	}
</script>

<aside id="contact" aria-label="Contact" class="card p-6">
	<h2 class="font-serif text-xl font-medium">{title}</h2>

	{#if contact.kind === 'details'}
		{#if contact.acceptedAt}
			<p class="mt-2 text-sm leading-normal text-ecohubs-dark">
				{first} accepted your request on {formatDay(contact.acceptedAt)}.
			</p>
		{/if}
		{#if selfNote}
			<p class="mt-2 text-sm leading-normal text-stone-600">{selfNote}</p>
		{/if}
		<ul class="mt-3.5 flex flex-col">
			{#each contact.channels as c (c.kind)}
				<li
					class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-stone-100 py-3"
				>
					<span class="flex min-w-0 flex-col gap-0.5">
						<span class="kicker text-[10.5px]">{c.label}</span>
						<span class="text-[15px] font-medium [overflow-wrap:anywhere]">{c.value}</span>
					</span>
					{#if c.href}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- mailto: or an external app link built on the server -->
						<a
							href={c.href}
							class="btn-secondary min-h-10 px-3.5 text-[13.5px]"
							{...c.kind === 'email' ? {} : { target: '_blank', rel: 'noopener noreferrer' }}
							>{c.action}{c.kind === 'email' ? '' : ' ↗'}</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{:else}
						<button
							type="button"
							class="btn-secondary min-h-10 px-3.5 text-[13.5px]"
							onclick={() => copy(c.value)}>{copied ? 'Copied' : c.action}</button
						>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if contact.kind === 'request'}
		<p class="mt-2.5 text-[15px] leading-relaxed text-stone-800">
			{first} shares contact details with members who ask first. Write a short note. {first} gets an email
			and answers in ecohubsOS. If the answer is yes, you get an email and the details appear here.
		</p>

		{#if contact.state === 'sent' && contact.openRequest}
			<div
				role="status"
				class="mt-4 rounded-[14px] border border-ecohubs-light bg-emerald-50 px-4 py-3.5 text-[14.5px] leading-normal text-ecohubs-dark"
			>
				Request sent on {formatDay(contact.openRequest.createdAt)}. If {first} accepts, you get an email
				and the details appear here. With no answer by {formatDay(contact.openRequest.expiresAt)}
				the request closes. You can ask again after that. Each person can be asked {CONTACT_LIMITS.perPerson}
				times in all, whatever the answer.
			</div>
			<button
				type="button"
				class="mt-2.5 min-h-11 px-1 text-sm font-medium text-ecohubs-dark underline underline-offset-[3px] disabled:opacity-50"
				disabled={busy}
				onclick={() => withdraw(contact.openRequest!.id)}>Withdraw request</button
			>
		{:else if contact.state === 'limit'}
			<div
				role="status"
				class="mt-4 rounded-[14px] border border-stone-200 bg-stone-100 px-4 py-3.5 text-[14.5px] leading-normal text-stone-700"
			>
				You have asked {first} three times, so you can’t ask again. A steward can help you find someone
				else who works on the same things.
			</div>
			<StewardsLink class="btn-secondary mt-3 min-h-11" />
		{:else if contact.state === 'busy'}
			<div
				role="status"
				class="mt-4 rounded-[14px] border border-stone-200 bg-stone-100 px-4 py-3.5 text-[14.5px] leading-normal text-stone-700"
			>
				You have sent {CONTACT_LIMITS.perDay} requests in the last 24 hours. You can ask {first} again
				tomorrow.
			</div>
		{:else if formOpen}
			<form class="mt-4" onsubmit={send}>
				<label class="flex flex-col gap-1.5 text-sm font-semibold">
					<span>What is it about? <span class="font-normal text-stone-600">(required)</span></span>
					<textarea
						rows="5"
						required
						maxlength={CONTACT_LIMITS.noteMax}
						bind:value={note}
						class="field resize-y leading-normal font-normal"
					></textarea>
					<span class="text-[13px] font-normal text-stone-600"
						>Up to {CONTACT_LIMITS.noteMax} characters. {first} sees this note and your profile, and decides
						from them.</span
					>
				</label>
				<div class="mt-3.5 flex flex-wrap gap-2.5">
					<button type="submit" class="btn-primary min-h-[46px]" disabled={busy || !note.trim()}
						>Send request</button
					>
					<button
						type="button"
						class="btn-secondary min-h-[46px]"
						onclick={() => {
							formOpen = false;
							problem = null;
						}}>Cancel</button
					>
				</div>
			</form>
		{:else}
			<button type="button" class="btn-primary mt-4 min-h-[46px]" onclick={() => (formOpen = true)}
				>Ask for contact details</button
			>
		{/if}
	{:else}
		<p class="mt-2.5 text-[15px] leading-relaxed text-stone-800">
			{first} doesn’t share contact details in ecohubsOS.
		</p>
		{#if selfNote}
			<p class="mt-2 text-sm leading-normal text-stone-600">{selfNote}</p>
		{:else}
			<p class="mt-2.5 text-[14.5px] leading-relaxed text-stone-700">
				Any projects on this page have their own links. For EcoHubs work, a steward can help you
				find someone else who works on the same things.
			</p>
			<StewardsLink class="btn-secondary mt-3.5 min-h-11" />
		{/if}
	{/if}

	{#if problem}
		<p role="alert" class="mt-3 text-sm text-rose-800">{problem}</p>
	{/if}
</aside>
