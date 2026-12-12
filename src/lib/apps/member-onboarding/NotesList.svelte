<script lang="ts">
	import Icon from '@iconify/svelte';
	import { type OnboardingNote, fmtDate } from './types';

	let {
		onboardingId,
		notes,
		onChanged
	}: { onboardingId: string; notes: OnboardingNote[]; onChanged: () => void } = $props();

	let newText = $state('');
	let adding = $state(false);
	let editingId = $state<string | null>(null);
	let editText = $state('');
	let busyId = $state<string | null>(null);
	let error = $state<string | null>(null);

	async function addNote() {
		if (!newText.trim() || adding) return;
		adding = true;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/notes`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: newText })
			});
			if (!res.ok) throw new Error('Could not add the note');
			newText = '';
			onChanged();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not add the note';
		} finally {
			adding = false;
		}
	}

	function startEdit(note: OnboardingNote) {
		editingId = note.id;
		editText = note.text;
	}

	async function saveEdit(noteId: string) {
		if (!editText.trim() || busyId) return;
		busyId = noteId;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/notes/${noteId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: editText })
			});
			if (!res.ok) throw new Error('Could not save the note');
			editingId = null;
			onChanged();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not save the note';
		} finally {
			busyId = null;
		}
	}

	async function deleteNote(noteId: string) {
		if (busyId) return;
		busyId = noteId;
		error = null;
		try {
			const res = await fetch(`/api/onboarding-board/${onboardingId}/notes/${noteId}`, {
				method: 'DELETE'
			});
			if (!res.ok) throw new Error('Could not delete the note');
			onChanged();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not delete the note';
		} finally {
			busyId = null;
		}
	}
</script>

<div class="space-y-2">
	{#if error}
		<div
			class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
			role="alert"
		>
			{error}
		</div>
	{/if}

	{#each notes as note (note.id)}
		<div class="rounded-xl border border-stone-200 px-3 py-2.5">
			{#if editingId === note.id}
				<label for="note-edit-{note.id}" class="sr-only">Edit note</label>
				<textarea
					id="note-edit-{note.id}"
					bind:value={editText}
					rows={3}
					class="field resize-y text-sm"
				></textarea>
				<div class="mt-2 flex flex-wrap justify-end gap-2">
					<button type="button" onclick={() => (editingId = null)} class="btn-secondary">
						Cancel
					</button>
					<button
						type="button"
						onclick={() => saveEdit(note.id)}
						disabled={busyId === note.id}
						class="btn-primary"
					>
						Save
					</button>
				</div>
			{:else}
				<p class="text-sm leading-normal whitespace-pre-wrap">{note.text}</p>
				<div class="mt-1 flex items-center justify-between gap-2">
					<span class="text-xs text-stone-600">
						{note.createdBy ?? 'Unknown'} · {fmtDate(note.createdAt)}
						{#if note.updatedAt && note.updatedAt !== note.createdAt}<span class="italic">
								(edited)</span
							>{/if}
					</span>
					<div class="-my-1.5 -mr-1.5 flex items-center">
						<button
							type="button"
							onclick={() => startEdit(note)}
							class="flex h-10 w-10 items-center justify-center rounded-full text-stone-500 hover:bg-stone-50 hover:text-ecohubs-dark"
							title="Edit"
							aria-label="Edit note"
						>
							<Icon icon="tabler:pencil" class="h-4 w-4" />
						</button>
						<button
							type="button"
							onclick={() => deleteNote(note.id)}
							disabled={busyId === note.id}
							class="flex h-10 w-10 items-center justify-center rounded-full text-stone-500 hover:bg-rose-50 hover:text-rose-800 disabled:opacity-50"
							title="Delete"
							aria-label="Delete note"
						>
							<Icon icon="tabler:trash" class="h-4 w-4" />
						</button>
					</div>
				</div>
			{/if}
		</div>
	{:else}
		<p class="text-[13.5px] text-stone-500">No notes yet.</p>
	{/each}

	<!-- Add new -->
	<div class="pt-1">
		<label for="note-new-{onboardingId}" class="mb-1.5 block text-[13px] text-stone-700">
			Add a note
		</label>
		<textarea
			id="note-new-{onboardingId}"
			bind:value={newText}
			placeholder="Only stewards and admins see notes."
			rows={2}
			class="field resize-y text-sm"
		></textarea>
		<div class="mt-2 flex justify-end">
			<button
				type="button"
				onclick={addNote}
				disabled={adding || !newText.trim()}
				class="btn-secondary"
			>
				{#if adding}
					<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
				{:else}
					<Icon icon="tabler:plus" class="h-4 w-4" />
				{/if}
				Add note
			</button>
		</div>
	</div>
</div>
