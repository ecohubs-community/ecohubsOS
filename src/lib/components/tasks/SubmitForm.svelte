<!--
	"Here's what I did": a few words, and photos or links. Photos are made
	smaller in the browser (which also drops their location) and uploaded one
	by one as they are added; the proof then names them. On a phone the send
	button sits in a bar fixed to the bottom of the screen.
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { LIMITS, MESSAGES, isSafeLink } from '$lib/tasks/validation';
	import { scaleImage, uploadName } from '$lib/utils/scale-image';

	let {
		taskId,
		note,
		busy = false,
		onsend,
		oncancel
	}: {
		taskId: string;
		/** The line under the form: what finishing now pays, and who checks it. */
		note: string;
		busy?: boolean;
		/** Resolves to field errors from the server, or null when it went through. */
		onsend: (proof: {
			bodyMd: string;
			links: string[];
			images: string[];
		}) => Promise<Record<string, string> | null>;
		oncancel: () => void;
	} = $props();

	interface Photo {
		key: string;
		preview: string;
		name: string | null;
		error: string | null;
	}

	const MAX_SIDE = 1600;
	const QUALITY = 0.8;

	let bodyMd = $state('');
	let links = $state<string[]>([]);
	let linkDraft = $state('');
	let addingLink = $state(false);
	let photos = $state<Photo[]>([]);
	let errors = $state<Record<string, string>>({});

	const uploading = $derived(photos.some((p) => p.name === null && p.error === null));
	const tooShort = $derived(bodyMd.trim().length < LIMITS.proofBody.min);

	let seq = 0;

	async function addFiles(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = '';
		for (const file of files) {
			if (photos.length >= LIMITS.proofImages) {
				errors = { ...errors, images: MESSAGES.tooManyImages };
				break;
			}
			const key = `p${++seq}`;
			photos.push({ key, preview: '', name: null, error: null });
			upload(key, file);
		}
	}

	function update(key: string, change: Partial<Photo>) {
		const i = photos.findIndex((p) => p.key === key);
		if (i >= 0) photos[i] = { ...photos[i], ...change };
	}

	async function upload(key: string, file: File) {
		let blob: Blob;
		try {
			blob = await scaleImage(file, MAX_SIDE, QUALITY);
		} catch {
			update(key, { error: "That file isn't a photo we can use." });
			return;
		}
		if (gone) return;
		update(key, { preview: URL.createObjectURL(blob) });
		const form = new FormData();
		form.append('image', blob, uploadName(blob, 'proof'));
		try {
			const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/images`, {
				method: 'POST',
				body: form
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) update(key, { error: data.message ?? 'The photo did not upload. Try again.' });
			else update(key, { name: data.name });
		} catch {
			update(key, { error: 'The photo did not upload. Check your connection and try again.' });
		}
	}

	// "Not yet", or leaving the page, must not keep the previews in memory.
	let gone = false;
	onDestroy(() => {
		gone = true;
		for (const p of photos) if (p.preview) URL.revokeObjectURL(p.preview);
	});

	function removePhoto(key: string) {
		const p = photos.find((x) => x.key === key);
		if (p?.preview) URL.revokeObjectURL(p.preview);
		photos = photos.filter((x) => x.key !== key);
	}

	function addLink() {
		const url = linkDraft.trim();
		if (!url) return;
		if (!isSafeLink(url)) {
			errors = { ...errors, links: MESSAGES.link };
			return;
		}
		if (links.length >= LIMITS.proofLinks) {
			errors = { ...errors, links: MESSAGES.tooManyLinks };
			return;
		}
		if (!links.includes(url)) links.push(url);
		linkDraft = '';
		addingLink = false;
		errors = { ...errors, links: '' };
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (tooShort) {
			errors = { bodyMd: MESSAGES.proofBody };
			return;
		}
		const result = await onsend({
			bodyMd: bodyMd.trim(),
			links,
			images: photos.filter((p) => p.name).map((p) => p.name as string)
		});
		if (result) errors = result;
	}
</script>

<form
	id="submit-work"
	aria-labelledby="submit-work-title"
	class="flex flex-col gap-4 rounded-[20px] border border-ecohubs-dark/30 bg-white px-4 py-[18px] sm:px-6 sm:py-6"
	onsubmit={send}
>
	<div>
		<h2 id="submit-work-title" class="font-serif text-[22px] font-medium">Here's what I did</h2>
		<p class="mt-1 text-sm leading-normal text-stone-600">
			The person who checks it reads this first. Say what you made and where to find it.
		</p>
	</div>

	<div class="flex flex-col gap-1.5">
		<label for="proof-body" class="text-[15px] font-semibold">What did you do?</label>
		<textarea
			id="proof-body"
			rows="6"
			class="field text-base leading-normal"
			maxlength={LIMITS.proofBody.max}
			aria-invalid={errors.bodyMd ? true : undefined}
			aria-describedby={errors.bodyMd ? 'proof-body-error' : undefined}
			bind:value={bodyMd}
		></textarea>
		<div class="flex justify-between gap-3">
			<p id="proof-body-error" class="text-sm text-rose-700">{errors.bodyMd ?? ''}</p>
			<p class="shrink-0 font-mono text-[11.5px] whitespace-nowrap text-ecohubs-muted">
				{bodyMd.length} / {LIMITS.proofBody.max}
			</p>
		</div>
	</div>

	<div class="flex flex-col gap-2.5">
		<p class="text-[15px] font-semibold">
			Add a photo or link <span class="font-normal text-ecohubs-muted">(optional)</span>
		</p>

		{#if photos.length > 0}
			<ul class="flex flex-wrap gap-3">
				{#each photos as p (p.key)}
					<li class="relative h-24 w-24">
						{#if p.preview}
							<img
								src={p.preview}
								alt="Photo {photos.indexOf(p) + 1}"
								class="h-24 w-24 rounded-xl object-cover {p.error ? 'opacity-40' : ''}"
							/>
						{:else}
							<span class="block h-24 w-24 animate-pulse rounded-xl bg-stone-200"></span>
						{/if}
						{#if p.name === null && p.error === null}
							<span
								class="absolute inset-x-1.5 bottom-1.5 h-1 overflow-hidden rounded-full bg-white/70"
							>
								<span class="block h-full w-2/3 animate-pulse bg-ecohubs-primary"></span>
							</span>
						{/if}
						<button
							type="button"
							aria-label="Remove photo {photos.indexOf(p) + 1}"
							class="absolute -top-2.5 -right-2.5 flex h-8 w-8 items-center justify-center rounded-full border border-stone-300 bg-white"
							onclick={() => removePhoto(p.key)}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg
							>
						</button>
					</li>
				{/each}
			</ul>
			{#each photos.filter((p) => p.error) as p (p.key)}
				<p class="text-sm text-rose-700">Photo {photos.indexOf(p) + 1}: {p.error}</p>
			{/each}
		{/if}
		<p class="text-[13px] text-stone-600">
			{uploading ? 'Uploading… ' : ''}Photos are made smaller on your device, and their location is
			removed.
		</p>
		{#if errors.images}<p class="text-sm text-rose-700">{errors.images}</p>{/if}

		<div class="flex flex-wrap gap-2.5">
			<label class="add sm:hidden">
				<svg
					width="22"
					height="22"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle></svg
				>
				Take a photo
				<input
					type="file"
					accept="image/*"
					capture="environment"
					class="sr-only"
					onchange={addFiles}
				/>
			</label>
			<label class="add">
				<svg
					width="22"
					height="22"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					><rect x="4" y="5" width="16" height="14" rx="2"></rect><path d="M4 16l5-5 4 4 2-2 5 5"
					></path></svg
				>
				<span class="sm:hidden">From your photos</span><span class="hidden sm:inline"
					>Add photos</span
				>
				<input type="file" accept="image/*" multiple class="sr-only" onchange={addFiles} />
			</label>
			<button type="button" class="add" onclick={() => (addingLink = true)}>
				<svg
					width="22"
					height="22"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					aria-hidden="true"
					><path
						d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"
					></path></svg
				>
				A link
			</button>
		</div>

		{#if addingLink}
			<div class="flex gap-2">
				<label for="proof-link" class="sr-only">Link</label>
				<input
					id="proof-link"
					type="url"
					inputmode="url"
					class="field"
					placeholder="https://"
					maxlength={LIMITS.link}
					bind:value={linkDraft}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							addLink();
						}
					}}
				/>
				<button type="button" class="btn-secondary" onclick={addLink}>Add</button>
			</div>
		{/if}
		{#each links as url, i (url)}
			<div
				class="flex min-h-12 items-center gap-2.5 rounded-xl border border-stone-200 pr-1.5 pl-3.5 text-sm"
			>
				<span class="min-w-0 flex-1 truncate text-stone-800">{url}</span>
				<button
					type="button"
					aria-label="Remove this link"
					class="flex h-11 w-11 items-center justify-center"
					onclick={() => links.splice(i, 1)}
				>
					<svg
						width="14"
						height="14"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.5"
						stroke-linecap="round"
						aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg
					>
				</button>
			</div>
		{/each}
		{#if errors.links}<p class="text-sm text-rose-700">{errors.links}</p>{/if}
	</div>

	<p class="rounded-xl bg-ecohubs-ivory px-3.5 py-3 text-sm leading-normal text-ecohubs-dark">
		{note}
	</p>

	<!-- On a phone, a bar fixed to the bottom; from sm up, buttons under the form. -->
	<div
		class="pb-safe fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t border-stone-200 bg-white px-4 pt-3 pb-6 sm:static sm:z-auto sm:flex-row sm:border-0 sm:p-0"
	>
		<button
			type="submit"
			class="btn-primary min-h-[52px] text-base sm:min-h-12"
			disabled={busy || uploading}>{busy ? 'Sending…' : 'Send it in'}</button
		>
		<button
			type="button"
			class="min-h-11 text-[14.5px] font-medium text-stone-600 sm:px-4"
			onclick={oncancel}>Not yet</button
		>
	</div>
</form>

<style>
	.add {
		display: inline-flex;
		min-height: 44px;
		cursor: pointer;
		align-items: center;
		gap: 8px;
		border-radius: 12px;
		border: 1px solid var(--color-stone-300);
		background: #fff;
		padding: 0 14px;
		font-size: 14px;
		font-weight: 500;
		color: var(--color-ecohubs-dark);
	}
	.add:focus-within {
		outline: 2px solid var(--color-ecohubs-dark);
		outline-offset: 2px;
	}
</style>
