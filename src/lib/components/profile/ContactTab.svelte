<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { CONTACT_LIMITS, type ContactMode } from '$lib/contact';
	import Avatar from '$lib/components/members/Avatar.svelte';
	import { patchProfile } from '$lib/profile-save';
	import SaveBar from './SaveBar.svelte';

	interface ContactForm {
		mode: ContactMode;
		email: string;
		discordUsername: string;
		whatsapp: string;
		telegram: string;
		canFillDiscord: boolean;
	}

	interface SharingRow {
		requestId: string;
		id: string;
		name: string;
		initials: string;
		avatar: string | null;
		since: string | null;
	}

	let {
		initial,
		accountEmail,
		sharing,
		savedMode,
		ownId
	}: {
		initial: ContactForm;
		accountEmail: string;
		sharing: SharingRow[];
		/** The setting as last saved, which is what members see now. */
		savedMode: ContactMode;
		ownId: string;
	} = $props();

	const MODES: { id: ContactMode; label: string; desc: string }[] = [
		{
			id: 'nobody',
			label: 'Nobody',
			desc: 'Members see your profile and projects, but no way to contact you.'
		},
		{
			id: 'request',
			label: 'Members who ask first',
			desc: `A member sends a request with a short note. You get an email and answer on Home in ecohubsOS. A request you don’t answer closes after ${CONTACT_LIMITS.expiryDays} days. The same member can ask you ${CONTACT_LIMITS.perPerson} times at most, declined requests included.`
		},
		{ id: 'all', label: 'All members', desc: 'Every member sees your details on your profile.' }
	];

	const startForm = () => ({
		mode: initial.mode,
		email: initial.email || accountEmail,
		discordUsername: initial.discordUsername,
		whatsapp: initial.whatsapp,
		telegram: initial.telegram
	});
	const discordLinked = () => initial.canFillDiscord || !!initial.discordUsername;
	let form = $state(startForm());
	let fromDiscord = $state(discordLinked());

	let busy = $state(false);
	let problem = $state<string | null>(null);
	// "Saved." holds only while the form still matches what was sent. An empty
	// email means the account email, so both read the same.
	let savedAs = $state<string | null>(null);
	const key = (f: typeof form) => JSON.stringify({ ...f, email: f.email.trim() || accountEmail });
	const saved = $derived(savedAs !== null && savedAs === key(form));
	let stopping = $state<string | null>(null);
	let stopProblem = $state<string | null>(null);

	// Members who connected Discord before usernames were stored: look the
	// username up when this tab first opens (the page mounts it then).
	onMount(() => {
		if (!initial.canFillDiscord) return;
		fetch('/api/profile/discord-username', { method: 'POST' })
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => {
				if (data?.discordUsername && !form.discordUsername) {
					form.discordUsername = data.discordUsername;
				}
			})
			.catch(() => {});
	});

	async function save() {
		busy = true;
		problem = null;
		savedAs = null;
		const sent = { ...form };
		problem = await patchProfile({
			contactMode: sent.mode,
			contactEmail: sent.email,
			discordUsername: sent.discordUsername,
			whatsapp: sent.whatsapp,
			telegram: sent.telegram
		});
		if (!problem) {
			savedAs = key(sent);
			if (!form.email.trim()) form.email = accountEmail;
			await invalidateAll();
		}
		busy = false;
	}

	async function stopSharing(requestId: string) {
		stopping = requestId;
		stopProblem = null;
		try {
			const res = await fetch(`/api/contact-requests/${requestId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'revoke' })
			});
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				stopProblem = data.message ?? 'That didn’t work. Try again in a moment.';
				return;
			}
			await invalidateAll();
		} catch {
			stopProblem = 'That didn’t work. Check your connection and try again.';
		} finally {
			stopping = null;
		}
	}
</script>

<div class="flex flex-col gap-4">
	<section class="card p-6">
		<h2 class="font-serif text-[21px] font-medium">Contact details</h2>
		<p class="mt-1.5 text-[14.5px] leading-relaxed text-stone-700">
			Your profile is in the members directory while your membership is active, trial included. Your
			contact details stay hidden until you choose otherwise here.
		</p>

		<fieldset class="mt-5 min-w-0">
			<legend class="mb-2.5 p-0 text-[14.5px] font-semibold">Who can see them</legend>
			<div class="flex flex-col gap-2">
				{#each MODES as m (m.id)}
					<label
						class="flex cursor-pointer items-start gap-3 rounded-[14px] border px-4 py-3.5 {form.mode ===
						m.id
							? 'border-ecohubs-dark bg-emerald-50'
							: 'border-stone-200 bg-white'}"
					>
						<input
							type="radio"
							name="contact-mode"
							value={m.id}
							bind:group={form.mode}
							class="mt-0.5 h-[18px] w-[18px] flex-none accent-ecohubs-dark"
						/>
						<span class="flex flex-col gap-0.5">
							<span class="text-[15px] font-semibold">{m.label}</span>
							<span class="text-[13.5px] leading-normal text-stone-700">{m.desc}</span>
						</span>
					</label>
				{/each}
			</div>
		</fieldset>

		<div
			class="mt-[26px] grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4 border-t border-stone-100 pt-[26px]"
		>
			<label class="flex flex-col gap-1.5 text-sm font-semibold"
				>Email
				<input
					type="email"
					autocomplete="email"
					maxlength={254}
					bind:value={form.email}
					class="field font-normal"
				/>
				<span class="text-[12.5px] leading-snug font-normal text-stone-600"
					>Starts as your account email. You can use another one.</span
				>
			</label>
			<label class="flex flex-col gap-1.5 text-sm font-semibold"
				>Discord
				<input
					maxlength={40}
					placeholder="username"
					autocapitalize="none"
					bind:value={form.discordUsername}
					oninput={() => (fromDiscord = false)}
					class="field font-normal"
				/>
				<span class="text-[12.5px] leading-snug font-normal text-stone-600"
					>{fromDiscord
						? 'Filled in from the Discord account you connected.'
						: 'Your Discord username, without the @.'}</span
				>
			</label>
			<label class="flex flex-col gap-1.5 text-sm font-semibold"
				>WhatsApp
				<input
					inputmode="tel"
					autocomplete="tel"
					maxlength={40}
					placeholder="+34 600 000 000"
					bind:value={form.whatsapp}
					class="field font-normal"
				/>
				<span class="text-[12.5px] leading-snug font-normal text-stone-600"
					>Phone number with country code. Whoever can see your details sees this number.</span
				>
			</label>
			<label class="flex flex-col gap-1.5 text-sm font-semibold"
				>Telegram
				<input
					maxlength={40}
					placeholder="@username"
					autocapitalize="none"
					bind:value={form.telegram}
					class="field font-normal"
				/>
			</label>
		</div>
		<p class="mt-4 text-[13px] leading-normal text-stone-600">
			Empty fields don’t appear on your profile. Admins can always see your account email in Manage
			members.
		</p>
	</section>

	<SaveBar what="contact settings" {ownId} {busy} {problem} {saved} onsave={save} />

	<section class="card p-6">
		<h2 class="font-serif text-[21px] font-medium">Sharing with</h2>
		<p class="mt-1.5 text-[14.5px] leading-relaxed text-stone-700">
			Members who can see your contact details because you accepted their request.
			{#if savedMode !== 'all'}Stopping hides your details from them again, and they aren’t told.{/if}
			New requests show up on Home, under Waiting on you.
		</p>
		{#if savedMode === 'nobody' && sharing.length > 0}
			<p class="mt-3 text-[14px] leading-normal text-stone-600">
				Your setting is Nobody, so they don’t see your details right now either. They will again if
				you choose Members who ask first.
			</p>
		{:else if savedMode === 'all'}
			<p class="mt-3 text-[14px] leading-normal text-stone-600">
				Your setting is All members, so every member sees your details, these members too. Stopping
				only ends an accepted request. To hide your details, choose Members who ask first or Nobody
				and save.
			</p>
		{/if}
		{#if stopProblem}
			<p role="alert" class="mt-3 text-[13.5px] text-rose-800">{stopProblem}</p>
		{/if}
		{#if sharing.length === 0}
			<p
				class="mt-4 rounded-[14px] border border-dashed border-stone-300 p-4 text-[14.5px] text-stone-600"
			>
				Nobody yet.
			</p>
		{:else}
			<ul class="mt-3.5">
				{#each sharing as s (s.requestId)}
					<li
						class="flex flex-wrap items-center justify-between gap-2.5 border-t border-stone-100 py-3.5"
					>
						<span class="flex items-center gap-3">
							<Avatar initials={s.initials} src={s.avatar} size="sm" />
							<span class="flex flex-col gap-0.5">
								<a
									href={resolve('/(app)/members/[id]', { id: s.id })}
									class="text-[15px] font-semibold text-stone-900">{s.name}</a
								>
								{#if s.since}
									<span class="text-[13px] text-stone-600">Accepted {s.since}</span>
								{/if}
							</span>
						</span>
						<button
							type="button"
							class="btn-secondary min-h-10 px-4 text-[13.5px]"
							disabled={stopping === s.requestId}
							onclick={() => stopSharing(s.requestId)}
							>{stopping === s.requestId ? 'Stopping…' : 'Stop sharing'}</button
						>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>
