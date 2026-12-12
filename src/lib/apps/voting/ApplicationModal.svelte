<script lang="ts">
	import Icon from '@iconify/svelte';
	import { portal } from '$lib/actions/portal';
	import ApplicationFields from '$lib/components/ApplicationFields.svelte';
	import { obscureEmail } from '$lib/utils/email.utils';

	interface Props {
		applicationId: string | null;
		open: boolean;
		onClose: () => void;
	}

	let { applicationId, open, onClose }: Props = $props();

	interface Application {
		id: string;
		fullName: string;
		email: string;
		formData: string;
		submittedAt: string;
		aiRecommendation: string | null;
	}

	let application = $state<Application | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);

	// Re-fetch whenever the modal opens for an application we don't hold yet.
	$effect(() => {
		if (!open || !applicationId) return;
		if (application?.id === applicationId) return;
		load(applicationId);
	});

	async function load(id: string) {
		loading = true;
		error = null;
		application = null;
		try {
			const res = await fetch(`/api/applications/${id}`);
			if (!res.ok) {
				throw new Error(
					res.status === 404
						? 'This application is not available to you.'
						: `Failed to load application (${res.status})`
				);
			}
			const data = await res.json();
			application = data.application;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load application';
		} finally {
			loading = false;
		}
	}

	const formData = $derived.by((): Record<string, unknown> => {
		if (!application) return {};
		try {
			return JSON.parse(application.formData) as Record<string, unknown>;
		} catch {
			return { fullName: application.fullName, email: application.email };
		}
	});

	function fmtDate(iso: string): string {
		return new Date(iso).toLocaleString();
	}

	function handleBackdrop(e: MouseEvent) {
		if (e.target === e.currentTarget) onClose();
	}

	function handleKey(e: KeyboardEvent) {
		if (e.key === 'Escape') onClose();
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/30 p-4"
		use:portal
		onclick={handleBackdrop}
		onkeydown={handleKey}
		role="dialog"
		aria-modal="true"
		aria-labelledby="application-modal-title"
		tabindex="-1"
	>
		<div
			class="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white"
		>
			<div class="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-4">
				<div class="min-w-0">
					<h2 id="application-modal-title" class="font-serif text-xl font-medium">
						Full application
					</h2>
					{#if application}
						<p class="mt-1 text-sm break-words text-stone-500">
							{application.fullName} · {obscureEmail(application.email)} · Submitted {fmtDate(
								application.submittedAt
							)}
						</p>
					{/if}
				</div>
				<button
					type="button"
					class="-mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-ecohubs-text"
					onclick={onClose}
					aria-label="Close"
				>
					<Icon icon="tabler:x" class="h-4 w-4" />
				</button>
			</div>

			<div class="overflow-y-auto px-6 py-5">
				{#if loading}
					<p class="text-sm text-stone-500">Loading application…</p>
				{:else if error}
					<div
						class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
					>
						{error}
					</div>
				{:else if application}
					<ApplicationFields {formData} aiRecommendation={application.aiRecommendation} />
				{/if}
			</div>

			<div class="flex justify-end border-t border-stone-200 px-6 py-4">
				<button type="button" class="btn-secondary" onclick={onClose}>Close</button>
			</div>
		</div>
	</div>
{/if}
