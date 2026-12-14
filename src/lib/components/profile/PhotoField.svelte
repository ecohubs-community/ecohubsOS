<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { auth } from '$lib/auth.svelte';
	import Avatar from '$lib/components/members/Avatar.svelte';
	import { scaleImage, uploadName } from '$lib/utils/scale-image';

	let { avatar, initials }: { avatar: string | null; initials: string } = $props();

	const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
	const MAX_BYTES = 2 * 1024 * 1024;

	let fileInput = $state<HTMLInputElement>();
	let busy = $state(false);
	let problem = $state<string | null>(null);

	function setStoreAvatar(url: string | null) {
		if (auth.user) auth.setUser({ ...auth.user, avatar: url });
	}

	async function upload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		problem = null;
		if (!TYPES.includes(file.type)) {
			problem = 'Choose a JPG, PNG or WebP image.';
			return;
		}
		busy = true;
		try {
			const blob = await scaleImage(file, 1024);
			if (blob.size > MAX_BYTES) {
				problem = 'That photo is too large, even scaled down. Try a smaller one.';
				return;
			}
			const body = new FormData();
			body.append('avatar', blob, uploadName(blob));
			const res = await fetch('/api/profile/avatar', { method: 'POST', body });
			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				problem = data.message ?? 'Uploading didn’t work. Try again in a moment.';
				return;
			}
			const data = await res.json();
			setStoreAvatar(data.avatarUrl);
			await invalidateAll();
		} catch {
			problem = 'That file couldn’t be read as an image.';
		} finally {
			busy = false;
		}
	}

	async function remove() {
		problem = null;
		busy = true;
		try {
			const res = await fetch('/api/profile/avatar', { method: 'DELETE' });
			if (!res.ok) {
				problem = 'Removing didn’t work. Try again in a moment.';
				return;
			}
			setStoreAvatar(null);
			await invalidateAll();
		} catch {
			problem = 'Removing didn’t work. Check your connection and try again.';
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex flex-wrap items-center gap-5">
	<Avatar {initials} src={avatar} size="lg" />
	<div class="flex flex-[1_1_240px] flex-col gap-2.5">
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn-primary min-h-11"
				disabled={busy}
				onclick={() => fileInput?.click()}
				>{busy ? 'One moment…' : avatar ? 'Change photo' : 'Upload a photo'}</button
			>
			{#if avatar}
				<button type="button" class="btn-secondary min-h-11" disabled={busy} onclick={remove}
					>Remove photo</button
				>
			{/if}
		</div>
		<input
			bind:this={fileInput}
			type="file"
			accept="image/jpeg,image/png,image/webp"
			class="hidden"
			onchange={upload}
		/>
		<p class="text-[13px] leading-normal text-stone-600">
			JPG, PNG or WebP, up to 2 MB. It is cut to a circle. Without a photo, members see your
			initials. A new photo is saved straight away.
		</p>
		{#if problem}
			<p role="alert" class="text-[13.5px] text-rose-800">{problem}</p>
		{/if}
	</div>
</div>
