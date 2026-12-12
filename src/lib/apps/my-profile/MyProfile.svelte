<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '@iconify/svelte';
	import { auth } from '$lib/auth.svelte';

	// State
	let isLoading = $state(true);
	let isSaving = $state(false);
	let isUploadingAvatar = $state(false);
	let error = $state<string | null>(null);
	let success = $state<string | null>(null);

	// Editable profile fields
	let displayName = $state('');
	let bio = $state('');
	let languages = $state('');
	let location = $state('');
	let contribution = $state('');
	let avatarUrl = $state<string | null>(null);
	let avatarPreview = $state<string | null>(null);
	let avatarBlob = $state<Blob | null>(null);
	let showOnWebsite = $state(true);
	let meetingSchedulingUrl = $state('');

	// Read-only derived from auth store
	let userName = $derived(auth.user?.name ?? '');
	let userEmail = $derived(auth.user?.email ?? '');
	let walletAddress = $derived(auth.user?.walletAddress ?? null);
	let shortWallet = $derived(auth.shortWalletAddress);
	let isAdmin = $derived(auth.userGroups.includes('EcoHubs Admin'));
	let isStewardOrAdmin = $derived(auth.isStewardOrAdmin);

	let fileInput = $state<HTMLInputElement>(undefined!);
	let successTimeout: ReturnType<typeof setTimeout>;

	onMount(async () => {
		try {
			const res = await fetch('/api/profile');
			if (!res.ok) throw new Error('Failed to load profile');
			const data = await res.json();
			displayName = data.displayName ?? '';
			bio = data.bio ?? '';
			languages = data.languages ?? '';
			location = data.location ?? '';
			contribution = data.contribution ?? '';
			avatarUrl = data.avatar;
			showOnWebsite = data.showOnWebsite ?? true;
			meetingSchedulingUrl = data.meetingSchedulingUrl ?? '';
		} catch {
			error = 'Failed to load profile data';
		} finally {
			isLoading = false;
		}
	});

	async function handleAvatarSelect(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
			error = 'Choose a JPEG, PNG or WebP image.';
			return;
		}

		error = null;

		try {
			const scaled = await scaleImage(file, 1024);
			avatarPreview = scaled.dataUrl;
			avatarBlob = scaled.blob;
		} catch {
			error = 'Failed to process image';
		}
	}

	function scaleImage(file: File, maxSize: number): Promise<{ dataUrl: string; blob: Blob }> {
		return new Promise((resolve, reject) => {
			const img = new Image();
			const objectUrl = URL.createObjectURL(file);
			img.onload = () => {
				URL.revokeObjectURL(objectUrl);
				let { width, height } = img;

				if (width > maxSize || height > maxSize) {
					if (width > height) {
						height = Math.round((height / width) * maxSize);
						width = maxSize;
					} else {
						width = Math.round((width / height) * maxSize);
						height = maxSize;
					}
				}

				const canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = height;
				const ctx = canvas.getContext('2d');
				if (!ctx) return reject(new Error('Canvas not supported'));

				ctx.drawImage(img, 0, 0, width, height);
				const dataUrl = canvas.toDataURL('image/webp', 0.85);

				canvas.toBlob(
					(blob) => {
						if (!blob) return reject(new Error('Failed to create blob'));
						resolve({ dataUrl, blob });
					},
					'image/webp',
					0.85
				);
			};
			img.onerror = () => {
				URL.revokeObjectURL(objectUrl);
				reject(new Error('Failed to load image'));
			};
			img.src = objectUrl;
		});
	}

	async function handleSave() {
		if (isSaving) return;
		isSaving = true;
		error = null;
		success = null;

		try {
			// Upload avatar if changed
			if (avatarBlob) {
				isUploadingAvatar = true;
				const formData = new FormData();
				formData.append('avatar', avatarBlob, 'avatar.webp');

				const avatarRes = await fetch('/api/profile/avatar', {
					method: 'POST',
					body: formData
				});

				if (!avatarRes.ok) {
					const data = await avatarRes.json().catch(() => ({}));
					throw new Error(data.message || 'Failed to upload avatar');
				}

				const avatarData = await avatarRes.json();
				avatarUrl = avatarData.avatarUrl;
				avatarPreview = null;
				avatarBlob = null;
				isUploadingAvatar = false;

				// Update auth store avatar
				if (auth.user) {
					auth.setUser({ ...auth.user, avatar: avatarUrl });
				}
			}

			// Save text fields
			const res = await fetch('/api/profile', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					displayName,
					bio,
					languages,
					location,
					contribution,
					showOnWebsite,
					// Only persisted server-side for stewards/admins.
					...(isStewardOrAdmin ? { meetingSchedulingUrl } : {})
				})
			});

			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.message || 'Failed to save profile');
			}

			// Update auth store
			if (auth.user) {
				auth.setUser({
					...auth.user,
					displayName: displayName || null,
					bio: bio || null,
					languages: languages || null,
					location: location || null,
					contribution: contribution || null,
					showOnWebsite,
					...(isStewardOrAdmin ? { meetingSchedulingUrl: meetingSchedulingUrl || null } : {})
				});
			}

			success = 'Profile saved.';
			clearTimeout(successTimeout);
			successTimeout = setTimeout(() => (success = null), 3000);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save profile';
		} finally {
			isSaving = false;
			isUploadingAvatar = false;
		}
	}

	function copyWallet() {
		if (walletAddress) {
			navigator.clipboard.writeText(walletAddress);
		}
	}
</script>

{#snippet fieldLabel(forId: string, text: string, icon?: string)}
	<label for={forId} class="flex items-center gap-1.5 text-sm font-medium text-stone-800">
		{#if icon}
			<Icon {icon} class="h-4 w-4 text-stone-500" />
		{/if}
		{text}
	</label>
{/snippet}

{#if isLoading}
	<div class="flex h-64 items-center justify-center">
		<Icon icon="tabler:loader-2" class="h-8 w-8 animate-spin text-stone-400" />
	</div>
{:else}
	<div class="max-w-2xl space-y-5">
		{#if error}
			<div
				class="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
				role="alert"
			>
				<Icon icon="tabler:alert-circle" class="h-4 w-4 shrink-0" />
				{error}
			</div>
		{/if}

		{#if success}
			<div
				class="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-ecohubs-dark"
				role="status"
			>
				<Icon icon="tabler:check" class="h-4 w-4 shrink-0" />
				{success}
			</div>
		{/if}

		<!-- Avatar and identity -->
		<section class="card p-5">
			<div class="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
				<button
					type="button"
					onclick={() => fileInput.click()}
					class="group relative h-24 w-24 shrink-0 overflow-hidden rounded-full bg-ecohubs-ivory ring-1 ring-stone-200 transition-shadow hover:ring-2 hover:ring-ecohubs-primary/60 focus-visible:ring-2 focus-visible:ring-ecohubs-dark focus-visible:outline-none"
					aria-label="Change your photo"
				>
					{#if avatarPreview}
						<img src={avatarPreview} alt="" class="h-full w-full object-cover" />
					{:else if avatarUrl}
						<img src={avatarUrl} alt="" class="h-full w-full object-cover" />
					{:else if auth.userImage}
						<img src={auth.userImage} alt="" class="h-full w-full object-cover" />
					{:else}
						<span
							class="flex h-full w-full items-center justify-center font-serif text-3xl font-medium text-ecohubs-dark"
						>
							{userName?.[0]?.toUpperCase() ?? '?'}
						</span>
					{/if}
					<div
						class="absolute inset-0 flex items-center justify-center bg-ecohubs-deep/50 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
					>
						<Icon icon="tabler:camera" class="h-6 w-6 text-white" />
					</div>
				</button>
				<input
					bind:this={fileInput}
					type="file"
					accept="image/jpeg,image/png,image/webp"
					class="hidden"
					onchange={handleAvatarSelect}
				/>

				<div class="min-w-0 flex-1 space-y-2 text-center sm:text-left">
					<div>
						<h2 class="font-serif text-xl font-medium text-ecohubs-text">{userName}</h2>
						<p class="text-sm break-words text-stone-500">{userEmail}</p>
					</div>
					<div class="flex flex-wrap justify-center gap-2 sm:justify-start">
						{#if isAdmin}
							<span class="tag bg-ecohubs-dark text-white">Admin</span>
						{:else}
							<span class="tag bg-emerald-100 text-ecohubs-dark">Member</span>
						{/if}
					</div>
					<p class="text-[13px] text-stone-500">
						{avatarPreview ? 'New photo chosen. Save to keep it.' : 'Click the photo to change it.'}
					</p>
				</div>
			</div>
		</section>

		<section class="card space-y-2 p-5">
			{@render fieldLabel('displayName', 'Display name')}
			<input
				id="displayName"
				type="text"
				bind:value={displayName}
				placeholder="How other members see your name"
				maxlength={100}
				class="field"
			/>
			<p class="text-[13px] text-stone-500">Shown instead of the name you sign in with.</p>
		</section>

		{#if walletAddress}
			<section class="card space-y-2 p-5">
				<span class="block text-sm font-medium text-stone-800">Wallet</span>
				<div class="flex items-center gap-2">
					<div
						class="min-w-0 flex-1 truncate rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 font-mono text-sm text-stone-700"
					>
						{shortWallet}
					</div>
					<button
						type="button"
						onclick={copyWallet}
						class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-stone-300 text-stone-600 transition-colors hover:border-ecohubs-dark hover:text-ecohubs-dark"
						title="Copy the full address"
						aria-label="Copy the full wallet address"
					>
						<Icon icon="tabler:copy" class="h-5 w-5" />
					</button>
				</div>
			</section>
		{/if}

		<section class="card space-y-2 p-5">
			<div class="flex items-center justify-between">
				{@render fieldLabel('bio', 'Bio')}
				<span class="font-mono text-[11px] text-stone-500">{bio.length}/2000</span>
			</div>
			<textarea
				id="bio"
				bind:value={bio}
				placeholder="A few lines about you"
				maxlength={2000}
				rows={4}
				class="field resize-y"
			></textarea>
		</section>

		<div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
			<section class="card space-y-2 p-5">
				{@render fieldLabel('languages', 'Languages', 'tabler:language')}
				<input
					id="languages"
					type="text"
					bind:value={languages}
					placeholder="e.g. English, German, Spanish"
					maxlength={200}
					class="field"
				/>
			</section>

			<section class="card space-y-2 p-5">
				{@render fieldLabel('location', 'Location', 'tabler:map-pin')}
				<input
					id="location"
					type="text"
					bind:value={location}
					placeholder="e.g. Berlin, Germany"
					maxlength={200}
					class="field"
				/>
			</section>
		</div>

		<section class="card space-y-2 p-5">
			<div class="flex items-center justify-between">
				{@render fieldLabel('contribution', 'Contribution')}
				<span class="font-mono text-[11px] text-stone-500">{contribution.length}/2000</span>
			</div>
			<textarea
				id="contribution"
				bind:value={contribution}
				placeholder="What you would like to help with"
				maxlength={2000}
				rows={3}
				class="field resize-y"
			></textarea>
		</section>

		<section class="card p-5">
			<label class="flex cursor-pointer items-start gap-3">
				<input
					type="checkbox"
					bind:checked={showOnWebsite}
					class="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-stone-300 text-ecohubs-dark focus:ring-ecohubs-dark"
				/>
				<div>
					<span class="text-sm font-medium text-stone-800">
						Show my profile on the EcoHubs website as a project contributor
					</span>
					<p class="mt-1 text-[13px] leading-relaxed text-stone-500">
						The website then shows your photo, display name, bio, languages, location and
						contribution. If you leave this off, it shows only your display name, XP and ECO
						balance.
					</p>
				</div>
			</label>
		</section>

		<!-- Buddy-call scheduling URL (stewards & admins only) -->
		{#if isStewardOrAdmin}
			<section class="card space-y-2 p-5">
				{@render fieldLabel(
					'meetingSchedulingUrl',
					'Buddy-call scheduling link',
					'tabler:calendar-clock'
				)}
				<input
					id="meetingSchedulingUrl"
					type="url"
					bind:value={meetingSchedulingUrl}
					placeholder="https://cal.com/you/buddy-call"
					maxlength={500}
					class="field"
				/>
				<p class="text-[13px] leading-relaxed text-stone-500">
					Your own Cal.com or Calendly link. It goes into the buddy-call invitation email on the
					Member onboarding page, in the Organization menu. Leave it empty to use the community
					calendar instead.
				</p>
			</section>
		{/if}

		<div class="flex flex-col gap-3 pb-4 sm:flex-row">
			<button type="button" onclick={handleSave} disabled={isSaving} class="btn-primary">
				{#if isSaving}
					<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
					{isUploadingAvatar ? 'Uploading photo…' : 'Saving…'}
				{:else}
					<Icon icon="tabler:device-floppy" class="h-4 w-4" />
					Save changes
				{/if}
			</button>

			<a
				href="https://sso.mediakular.com/if/flow/default-password-change/"
				target="_blank"
				rel="noopener noreferrer"
				class="btn-secondary"
			>
				<Icon icon="tabler:key" class="h-4 w-4" />
				Change password
				<Icon icon="tabler:external-link" class="h-3.5 w-3.5" />
			</a>
		</div>
	</div>
{/if}
