<script lang="ts">
	import { resolve } from '$app/paths';

	let {
		what,
		ownId,
		busy,
		problem,
		saved,
		onsave
	}: {
		/** "profile", "projects" or "contact settings". */
		what: string;
		ownId: string;
		busy: boolean;
		problem: string | null;
		saved: boolean;
		onsave: () => void;
	} = $props();
</script>

{#if problem}
	<p
		role="alert"
		class="rounded-[14px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14.5px] text-rose-900"
	>
		{problem}
	</p>
{/if}
<div class="flex flex-wrap items-center gap-2.5">
	<button type="button" class="btn-primary min-h-[46px] px-6" disabled={busy} onclick={onsave}
		>{busy ? 'Saving…' : `Save ${what}`}</button
	>
	<a href={resolve('/(app)/members/[id]', { id: ownId })} class="btn-secondary min-h-[46px]"
		>See your profile as a member</a
	>
	{#if saved}
		<span role="status" class="text-sm font-medium text-ecohubs-dark">Saved.</span>
	{/if}
</div>
