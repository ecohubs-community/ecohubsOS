<script lang="ts">
	import { auth } from '$lib/auth.svelte';
	import { badges } from '$lib/badges.svelte';
	import ApplicationFields from '$lib/components/ApplicationFields.svelte';
	import Icon from '@iconify/svelte';
	import { tick, untrack } from 'svelte';
	import { fade, slide } from 'svelte/transition';
	import { obscureEmail } from '$lib/utils/email.utils';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	interface Application {
		id: string;
		fullName: string;
		email: string;
		formData: string; // JSON string containing all form fields
		status: string;
		submittedAt: string;
		// Legacy Snapshot identifiers — preserved for read-only display
		// of historical applications until Phase 5 cuts the columns.
		snapshotProposalId: string | null;
		snapshotProposalLink: string | null;
		aiRecommendation: string | null;
		confirmationEmailSentAt: string | null;
		rejectionEmailSentAt: string | null;
		// Local-proposal id for new applications (auto-created on submit)
		proposalId: string | null;
		// Enriched fields from API (now sourced from local proposals)
		votingStatus: 'none' | 'active' | 'closed';
		votingResult: 'approved' | 'rejected' | 'needs_review' | null;
		votingEnd: number | null;
		votingScores: number[] | null;
		// Admin cancellation (soft-delete)
		cancelledAt: string | null;
		cancellationReason: string | null;
		cancelledBy: string | null;
	}

	// Mirrors the application form schema in
	// `ecohubs.community/src/lib/config/application-questions.ts`. The index
	// signature is `unknown` so externally-submitted payloads can carry any
	// extra fields without fighting the types.
	interface FormData {
		// PAGE 1 — Basic Information
		fullName: string;
		email: string;
		location?: string;
		timeAvailability?: string;
		languages?: string;
		discovery?: string;

		// PAGE 2 — Values & Vision
		resonanceCombined?: string;
		natureCommunityMeaning?: string;
		values?: string[];

		// PAGE 3 — Emotional Maturity & Communication
		groupWork?: string;
		teamworkMoment?: string;
		disagreementResponse?: string;
		disagreementResponseOther?: string;
		ideaNotChosen?: string;
		ideaNotChosenOther?: string;
		comfortFeedback?: number;
		comfortAskingHelp?: number;
		adaptToChange?: number;
		decisionMakingValue?: string;

		// PAGE 4 — Motivation, Contribution, Skills
		motivation?: string;
		contribution?: string;
		receiveLearn?: string;
		experienceAreas?: string[];
		experienceAreasOther?: string;
		proudProject?: string;
		bestWorkEnvironments?: string;

		// PAGE 5 — Stability, Challenges, Next Steps
		manageCommitments?: string;
		collaborationChallengesMerged?: string;
		concernsDoubts?: string;
		howStartContributing?: string;
		anythingElse?: string;

		[key: string]: unknown;
	}

	function parseFormData(app: Application): FormData {
		try {
			return JSON.parse(app.formData) as FormData;
		} catch {
			// Fallback for legacy data or parse errors
			return { fullName: app.fullName, email: app.email };
		}
	}

	let applications = $state<Application[]>([]);
	let isLoading = $state(true);
	let error = $state<string | null>(null);
	let statusMessage = $state<{ type: 'success' | 'error'; text: string } | null>(null);
	let expandedId = $state<string | null>(null);
	let sendingEmailFor = $state<string | null>(null);
	let sendingRejectionFor = $state<string | null>(null);
	let viewingApplication = $state<Application | null>(null);
	// Set from `?application=ID` (links from the Organization overview).
	let highlightedId = $state<string | null>(null);

	// Cancellation modal state
	const CANCEL_REASON_MIN = 10;
	const CANCEL_REASON_MAX = 2000;
	let cancellingApp = $state<Application | null>(null);
	let cancelReason = $state('');
	let cancelSendEmail = $state(false);
	let cancelIncludeReason = $state(false);
	let cancelSubmitting = $state(false);
	let cancelError = $state<string | null>(null);

	function openCancelModal(app: Application) {
		cancellingApp = app;
		cancelReason = '';
		cancelSendEmail = false;
		cancelIncludeReason = false;
		cancelSubmitting = false;
		cancelError = null;
	}

	function closeCancelModal() {
		if (cancelSubmitting) return;
		cancellingApp = null;
		cancelError = null;
	}

	function openProposal(proposalId: string) {
		goto(`/votes?proposal=${encodeURIComponent(proposalId)}`);
	}

	async function loadApplications() {
		isLoading = true;
		error = null;
		try {
			const response = await fetch('/api/applications');
			if (!response.ok) {
				throw new Error('Failed to load applications');
			}
			const data = await response.json();
			applications = data.applications;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load applications';
		} finally {
			isLoading = false;
		}
	}

	function formatDate(dateString: string): string {
		const date = new Date(dateString);
		const now = new Date();
		const diffMs = now.getTime() - date.getTime();
		const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

		if (diffDays === 0) return 'Today';
		if (diffDays === 1) return 'Yesterday';
		if (diffDays < 7) return `${diffDays} days ago`;
		return date.toLocaleDateString();
	}

	function formatVotingTimeRemaining(endTimestamp: number): string {
		const now = Math.floor(Date.now() / 1000);
		const remaining = endTimestamp - now;

		if (remaining <= 0) return 'Ended';

		const days = Math.floor(remaining / 86400);
		const hours = Math.floor((remaining % 86400) / 3600);
		const minutes = Math.floor((remaining % 3600) / 60);

		if (days > 0) return `${days}d ${hours}h remaining`;
		if (hours > 0) return `${hours}h ${minutes}m remaining`;
		return `${minutes}m remaining`;
	}

	// Emerald = done, amber = someone needs to act, rose = rejected,
	// ivory = vote under way, stone = neutral.
	function getStatusColor(app: Application): string {
		if (app.status === 'cancelled') return 'bg-stone-200 text-stone-700';
		if (app.status === 'pending') return 'bg-amber-100 text-amber-900';
		if (app.votingStatus === 'active') return 'bg-ecohubs-ivory text-ecohubs-dark';
		if (app.votingStatus === 'closed') {
			if (app.votingResult === 'approved') {
				return app.confirmationEmailSentAt
					? 'bg-emerald-100 text-ecohubs-dark'
					: 'bg-amber-100 text-amber-900';
			}
			if (app.votingResult === 'rejected') return 'bg-rose-100 text-rose-800';
			if (app.votingResult === 'needs_review') return 'bg-amber-100 text-amber-900';
		}
		// Fallback for proposal_created without voting data
		if (app.status === 'proposal_created') return 'bg-ecohubs-ivory text-ecohubs-dark';
		return 'bg-stone-200 text-stone-700';
	}

	function getStatusLabel(app: Application): string {
		if (app.status === 'cancelled') return 'Cancelled';
		if (app.status === 'pending') return 'Pending review';
		if (app.votingStatus === 'active') return 'Vote open';
		if (app.votingStatus === 'closed') {
			if (app.votingResult === 'approved') {
				return app.confirmationEmailSentAt ? 'Approved, email sent' : 'Approved';
			}
			if (app.votingResult === 'rejected') {
				return app.rejectionEmailSentAt ? 'Rejected, email sent' : 'Rejected';
			}
			if (app.votingResult === 'needs_review') return 'Needs review';
			return 'Vote closed';
		}
		// Fallback
		if (app.status === 'proposal_created') return 'Proposal created';
		return app.status;
	}

	async function sendConfirmationEmail(app: Application, resend = false) {
		if (!auth.isAdmin) {
			statusMessage = { type: 'error', text: 'Only admins can send confirmation emails' };
			return;
		}

		sendingEmailFor = app.id;
		statusMessage = null;

		try {
			const response = await fetch(
				`/api/applications/${app.id}/confirm${resend ? '?resend=true' : ''}`,
				{ method: 'POST' }
			);

			if (!response.ok) {
				const data = await response.json().catch(() => ({ message: 'Unknown error' }));
				throw new Error(data.message || `Failed to send confirmation email (${response.status})`);
			}

			const data = await response.json();

			// Update local state
			const idx = applications.findIndex((a) => a.id === app.id);
			if (idx !== -1) {
				applications[idx] = {
					...applications[idx],
					confirmationEmailSentAt: data.sentAt
				};
			}

			// Also update the viewing application if we're in detail view
			if (viewingApplication && viewingApplication.id === app.id) {
				viewingApplication = {
					...viewingApplication,
					confirmationEmailSentAt: data.sentAt
				};
			}

			statusMessage = {
				type: 'success',
				text: `Confirmation email ${resend ? 'resent' : 'sent'} to ${app.email}`
			};

			// Refresh badge counts
			badges.refresh();
		} catch (err) {
			console.error('Error sending confirmation email:', err);
			statusMessage = {
				type: 'error',
				text: err instanceof Error ? err.message : 'Failed to send confirmation email'
			};
		} finally {
			sendingEmailFor = null;
		}
	}

	async function sendRejectionEmail(app: Application) {
		if (!auth.isAdmin) {
			statusMessage = { type: 'error', text: 'Only admins can send rejection emails' };
			return;
		}

		sendingRejectionFor = app.id;
		statusMessage = null;

		try {
			const response = await fetch(`/api/applications/${app.id}/reject`, {
				method: 'POST'
			});

			if (!response.ok) {
				const data = await response.json().catch(() => ({ message: 'Unknown error' }));
				throw new Error(data.message || `Failed to send rejection email (${response.status})`);
			}

			const data = await response.json();

			// Update local state
			const idx = applications.findIndex((a) => a.id === app.id);
			if (idx !== -1) {
				applications[idx] = {
					...applications[idx],
					rejectionEmailSentAt: data.sentAt
				};
			}

			// Also update the viewing application if we're in detail view
			if (viewingApplication && viewingApplication.id === app.id) {
				viewingApplication = {
					...viewingApplication,
					rejectionEmailSentAt: data.sentAt
				};
			}

			statusMessage = {
				type: 'success',
				text: `Rejection email sent to ${app.email}`
			};

			// Refresh badge counts
			badges.refresh();
		} catch (err) {
			console.error('Error sending rejection email:', err);
			statusMessage = {
				type: 'error',
				text: err instanceof Error ? err.message : 'Failed to send rejection email'
			};
		} finally {
			sendingRejectionFor = null;
		}
	}

	async function submitCancellation() {
		if (!cancellingApp || cancelSubmitting) return;
		if (!auth.isAdmin) {
			cancelError = 'Only EcoHubs Admins can cancel applications';
			return;
		}
		const reason = cancelReason.trim();
		if (reason.length < CANCEL_REASON_MIN) {
			cancelError = `Reason is required (min ${CANCEL_REASON_MIN} characters)`;
			return;
		}

		cancelSubmitting = true;
		cancelError = null;
		const appId = cancellingApp.id;
		const appEmail = cancellingApp.email;

		try {
			const response = await fetch(`/api/applications/${appId}/cancel`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					reason,
					sendRejectionEmail: cancelSendEmail,
					includeReasonInEmail: cancelSendEmail && cancelIncludeReason
				})
			});

			if (!response.ok) {
				const data = await response.json().catch(() => ({ message: 'Unknown error' }));
				throw new Error(data.message || `Failed to cancel application (${response.status})`);
			}

			const data = (await response.json()) as {
				application: Application;
				proposalWithdrawn: boolean;
				rejectionEmailSentAt: string | null;
			};

			const idx = applications.findIndex((a) => a.id === appId);
			if (idx !== -1) {
				applications[idx] = { ...applications[idx], ...data.application };
			}
			if (viewingApplication && viewingApplication.id === appId) {
				viewingApplication = { ...viewingApplication, ...data.application };
			}

			cancellingApp = null;
			statusMessage = {
				type: 'success',
				text: data.rejectionEmailSentAt
					? `Application cancelled. Rejection email sent to ${appEmail}`
					: 'Application cancelled'
			};
			badges.refresh();
		} catch (err) {
			cancelError = err instanceof Error ? err.message : 'Failed to cancel application';
		} finally {
			cancelSubmitting = false;
		}
	}

	function toggleExpanded(id: string) {
		expandedId = expandedId === id ? null : id;
	}

	function viewApplication(app: Application) {
		viewingApplication = app;
	}

	function closeApplicationView() {
		viewingApplication = null;
	}

	$effect(() => {
		loadApplications();
	});

	// `/applications?application=ID` opens that application in the list,
	// scrolls to it and marks it, once the list has loaded.
	$effect(() => {
		const id = page.url.searchParams.get('application');
		if (!id || isLoading) return;
		untrack(() => focusApplication(id));
	});

	async function focusApplication(id: string) {
		if (!applications.some((a) => a.id === id)) return;
		viewingApplication = null;
		expandedId = id;
		highlightedId = id;
		await tick();
		const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		document
			.getElementById(`application-${id}`)
			?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
	}
</script>

{#snippet statusBadge(app: Application)}
	<span class="tag {getStatusColor(app)}">
		{getStatusLabel(app)}
	</span>
	{#if app.votingStatus === 'active' && app.votingEnd}
		<span class="font-mono text-[11px] text-stone-500">
			{formatVotingTimeRemaining(app.votingEnd)}
		</span>
	{/if}
{/snippet}

{#snippet avatar(name: string)}
	<div
		class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ecohubs-ivory font-serif text-base font-medium text-ecohubs-dark"
		aria-hidden="true"
	>
		{name[0].toUpperCase()}
	</div>
{/snippet}

{#snippet actionButtons(app: Application)}
	{#if app.proposalId}
		<button
			type="button"
			class="btn-secondary"
			onclick={() => app.proposalId && openProposal(app.proposalId)}
		>
			<Icon icon="tabler:checkbox" class="h-4 w-4" />
			View the vote
		</button>
	{:else if app.snapshotProposalLink}
		<a
			href={app.snapshotProposalLink}
			target="_blank"
			rel="noopener noreferrer"
			class="btn-secondary"
		>
			<Icon icon="tabler:external-link" class="h-4 w-4" />
			View on Snapshot (old vote)
		</a>
	{/if}
	{#if app.status !== 'cancelled'}
		{#if auth.isAdmin && (app.votingResult === 'approved' || app.votingResult === 'needs_review') && !app.confirmationEmailSentAt && !app.rejectionEmailSentAt}
			<button
				type="button"
				class="btn-primary"
				onclick={() => sendConfirmationEmail(app)}
				disabled={sendingEmailFor !== null}
			>
				{#if sendingEmailFor === app.id}
					<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
					Sending…
				{:else}
					<Icon icon="tabler:mail-forward" class="h-4 w-4" />
					Send confirmation email
				{/if}
			</button>
		{:else if app.confirmationEmailSentAt}
			<span class="inline-flex items-center gap-2 px-1 py-2.5 text-sm text-ecohubs-dark">
				<Icon icon="tabler:mail-check" class="h-4 w-4" />
				Confirmation sent {formatDate(app.confirmationEmailSentAt).toLowerCase()}
			</span>
			{#if auth.isAdmin}
				<button
					type="button"
					class="btn-secondary"
					onclick={() => sendConfirmationEmail(app, true)}
					disabled={sendingEmailFor !== null}
				>
					{#if sendingEmailFor === app.id}
						<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
						Resending…
					{:else}
						<Icon icon="tabler:mail-forward" class="h-4 w-4" />
						Resend
					{/if}
				</button>
			{/if}
		{/if}
		{#if auth.isAdmin && (app.votingResult === 'rejected' || app.votingResult === 'needs_review') && !app.rejectionEmailSentAt && !app.confirmationEmailSentAt}
			<button
				type="button"
				class="btn-danger"
				onclick={() => sendRejectionEmail(app)}
				disabled={sendingRejectionFor !== null}
			>
				{#if sendingRejectionFor === app.id}
					<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
					Sending…
				{:else}
					<Icon icon="tabler:mail-off" class="h-4 w-4" />
					Send rejection email
				{/if}
			</button>
		{:else if app.rejectionEmailSentAt}
			<span class="inline-flex items-center gap-2 px-1 py-2.5 text-sm text-stone-600">
				<Icon icon="tabler:mail-check" class="h-4 w-4" />
				Rejection sent {formatDate(app.rejectionEmailSentAt).toLowerCase()}
			</span>
		{/if}
		{#if auth.isAdmin}
			<button type="button" class="btn-danger" onclick={() => openCancelModal(app)}>
				<Icon icon="tabler:ban" class="h-4 w-4" />
				Cancel application
			</button>
		{/if}
	{/if}
{/snippet}

{#snippet cancellationDetails(app: Application)}
	{#if app.status === 'cancelled' && app.cancellationReason}
		<div class="mb-5 rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-sm text-stone-700">
			<div
				class="mb-1.5 flex items-center gap-2 font-mono text-[11px] tracking-[0.12em] text-stone-500 uppercase"
			>
				<Icon icon="tabler:ban" class="h-3.5 w-3.5" />
				Cancelled by an admin{app.cancelledAt ? ` · ${formatDate(app.cancelledAt)}` : ''}
			</div>
			<div class="whitespace-pre-wrap">{app.cancellationReason}</div>
		</div>
	{/if}
{/snippet}

<div class="flex max-w-4xl flex-col gap-4">
	{#if viewingApplication}
		<!-- Full application -->
		{@const formData = parseFormData(viewingApplication)}
		<div class="flex flex-col gap-5" in:fade={{ duration: 150 }}>
			<div>
				<button type="button" class="btn-secondary" onclick={closeApplicationView}>
					<Icon icon="tabler:arrow-left" class="h-4 w-4" />
					All applications
				</button>
			</div>

			<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
				<div class="flex min-w-0 items-center gap-3">
					{@render avatar(viewingApplication.fullName)}
					<div class="min-w-0">
						<h2 class="font-serif text-xl font-medium text-ecohubs-text">
							{viewingApplication.fullName}
						</h2>
						<p class="text-[13px] break-words text-stone-500">
							{obscureEmail(viewingApplication.email)} · Applied {formatDate(
								viewingApplication.submittedAt
							).toLowerCase()}
						</p>
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-2 sm:ml-auto">
					{@render statusBadge(viewingApplication)}
				</div>
			</div>

			<div class="card p-5 md:p-7">
				{@render cancellationDetails(viewingApplication)}
				<ApplicationFields {formData} aiRecommendation={viewingApplication.aiRecommendation} />
			</div>

			<div class="flex flex-wrap gap-2">
				{@render actionButtons(viewingApplication)}
			</div>
		</div>
	{:else}
		<details class="group card px-5 py-1 text-sm text-stone-600">
			<summary
				class="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 py-2 font-medium text-stone-800 [&::-webkit-details-marker]:hidden"
			>
				<span class="flex items-center gap-2">
					<Icon icon="tabler:help-circle" class="h-4 w-4 text-ecohubs-primary" />
					How applications work
				</span>
				<Icon
					icon="tabler:chevron-down"
					class="h-4 w-4 text-stone-400 transition-transform group-open:rotate-180"
				/>
			</summary>
			<div class="space-y-2 border-t border-stone-100 pt-3 pb-4 leading-relaxed">
				<p>
					Someone applies on ecohubs.community and a vote on them opens on the Votes page. Open an
					application here to read everything they wrote, or go to its vote.
				</p>
				<p>
					When the vote closes, an admin sends the applicant a confirmation or a rejection email
					from this page. Admins can also cancel an application, for example when it is spam. That
					withdraws its vote.
				</p>
			</div>
		</details>

		{#if statusMessage}
			<div
				class="flex items-center gap-2 rounded-xl border py-1 pr-1 pl-3.5 text-sm {statusMessage.type ===
				'success'
					? 'border-emerald-200 bg-emerald-50 text-ecohubs-dark'
					: 'border-rose-200 bg-rose-50 text-rose-800'}"
				role="status"
				transition:fade={{ duration: 150 }}
			>
				<Icon
					icon={statusMessage.type === 'success' ? 'tabler:check' : 'tabler:alert-circle'}
					class="h-5 w-5 shrink-0"
				/>
				<span class="min-w-0 flex-1 break-words">{statusMessage.text}</span>
				<button
					type="button"
					class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-stone-900/5"
					onclick={() => (statusMessage = null)}
					aria-label="Dismiss"
				>
					<Icon icon="tabler:x" class="h-4 w-4" />
				</button>
			</div>
		{/if}

		<div class="space-y-3">
			{#if isLoading}
				<div class="flex items-center justify-center py-12">
					<Icon icon="tabler:loader-2" class="h-8 w-8 animate-spin text-stone-400" />
				</div>
			{:else if error}
				<div class="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-rose-800">
					<Icon icon="tabler:alert-circle" class="mx-auto mb-2 h-8 w-8" />
					<p>{error}</p>
					<button type="button" class="btn-secondary mt-4" onclick={loadApplications}>
						Try again
					</button>
				</div>
			{:else if applications.length === 0}
				<div class="card p-10 text-center text-stone-500">
					<Icon icon="tabler:inbox" class="mx-auto mb-2 h-10 w-10 text-stone-400" />
					<p>No applications yet.</p>
				</div>
			{:else}
				{#each applications as app (app.id)}
					<div
						id="application-{app.id}"
						class="scroll-mt-24 rounded-2xl border bg-white transition-colors {highlightedId ===
						app.id
							? 'border-ecohubs-primary ring-2 ring-ecohubs-primary/20'
							: app.status === 'cancelled'
								? 'border-stone-200/80 opacity-75'
								: 'border-stone-200/80 hover:border-ecohubs-primary/50'}"
					>
						<button
							type="button"
							class="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4 text-left"
							onclick={() => toggleExpanded(app.id)}
							aria-expanded={expandedId === app.id}
						>
							<div class="flex min-w-0 items-center gap-3">
								{@render avatar(app.fullName)}
								<div class="min-w-0">
									<h3 class="truncate font-medium text-ecohubs-text">{app.fullName}</h3>
									<p class="truncate text-[13px] text-stone-500">
										{obscureEmail(app.email)} · {formatDate(app.submittedAt)}
									</p>
								</div>
							</div>
							<div class="ml-auto flex items-center gap-2.5">
								{@render statusBadge(app)}
								<Icon
									icon={expandedId === app.id ? 'tabler:chevron-up' : 'tabler:chevron-down'}
									class="h-5 w-5 text-stone-400"
								/>
							</div>
						</button>

						{#if expandedId === app.id}
							{@const formData = parseFormData(app)}
							<div class="border-t border-stone-100 p-4 md:p-5" transition:slide>
								{@render cancellationDetails(app)}
								{#if formData.motivation}
									<div class="mb-4">
										<h4
											class="mb-1 font-mono text-[11px] tracking-[0.12em] text-stone-500 uppercase"
										>
											Motivation
										</h4>
										<p class="text-sm leading-relaxed text-stone-700">
											{formData.motivation.length > 200
												? formData.motivation.slice(0, 200) + '…'
												: formData.motivation}
										</p>
									</div>
								{/if}

								{#if formData.contribution}
									<div class="mb-4">
										<h4
											class="mb-1 font-mono text-[11px] tracking-[0.12em] text-stone-500 uppercase"
										>
											Contribution
										</h4>
										<p class="text-sm leading-relaxed text-stone-700">
											{formData.contribution.length > 200
												? formData.contribution.slice(0, 200) + '…'
												: formData.contribution}
										</p>
									</div>
								{/if}

								{#if formData.location || formData.languages}
									<div class="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-stone-500">
										{#if formData.location}
											<span class="flex items-center gap-1">
												<Icon icon="tabler:map-pin" class="h-3.5 w-3.5" />
												{formData.location}
											</span>
										{/if}
										{#if formData.languages}
											<span class="flex items-center gap-1">
												<Icon icon="tabler:language" class="h-3.5 w-3.5" />
												{formData.languages}
											</span>
										{/if}
									</div>
								{/if}

								<div class="flex flex-wrap gap-2">
									<button type="button" class="btn-secondary" onclick={() => viewApplication(app)}>
										<Icon icon="tabler:eye" class="h-4 w-4" />
										Read the full application
									</button>
									{@render actionButtons(app)}
								</div>
							</div>
						{/if}
					</div>
				{/each}
			{/if}
		</div>
	{/if}

	{#if cancellingApp}
		<div
			class="fixed inset-0 z-[9999] flex items-center justify-center bg-stone-900/30 p-4"
			onclick={(e) => {
				if (e.target === e.currentTarget) closeCancelModal();
			}}
			onkeydown={(e) => {
				if (e.key === 'Escape') closeCancelModal();
			}}
			role="dialog"
			aria-modal="true"
			aria-labelledby="cancel-application-title"
			tabindex="-1"
		>
			<div
				class="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white"
			>
				<div
					class="flex items-center justify-between gap-3 border-b border-stone-100 py-3 pr-3 pl-6"
				>
					<h2
						id="cancel-application-title"
						class="font-serif text-lg font-medium text-ecohubs-text"
					>
						Cancel the application from {cancellingApp.fullName}
					</h2>
					<button
						type="button"
						class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800"
						onclick={closeCancelModal}
						disabled={cancelSubmitting}
						aria-label="Close"
					>
						<Icon icon="tabler:x" class="h-4 w-4" />
					</button>
				</div>

				<div class="space-y-4 overflow-y-auto px-6 py-5">
					<p class="text-sm leading-relaxed text-stone-600">
						This marks the application as cancelled and withdraws its vote. Every member can read
						the reason you give here, on the withdrawn vote under Past on the Votes page.
					</p>

					<div>
						<label for="cancel-reason" class="mb-1.5 block text-sm font-medium text-stone-800">
							Reason <span class="text-rose-700">*</span>
						</label>
						<textarea
							id="cancel-reason"
							rows="4"
							maxlength={CANCEL_REASON_MAX}
							bind:value={cancelReason}
							placeholder="Why is this application being cancelled? Members will see this."
							class="field resize-y text-sm"
						></textarea>
						<div class="mt-1 text-right font-mono text-[11px] text-stone-500">
							{cancelReason.length} / {CANCEL_REASON_MAX}
						</div>
					</div>

					<label
						class="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5"
					>
						<input
							type="checkbox"
							bind:checked={cancelSendEmail}
							class="mt-0.5 h-4 w-4 cursor-pointer rounded border-stone-300 text-ecohubs-dark focus:ring-ecohubs-dark"
						/>
						<span class="text-sm text-stone-800">
							<span class="font-medium">Send the applicant a rejection email</span>
							<span class="block text-[13px] text-stone-500">
								Off by default, so spam gets no reply.
							</span>
						</span>
					</label>

					{#if cancelSendEmail}
						<label
							class="ml-7 flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5"
							transition:slide
						>
							<input
								type="checkbox"
								bind:checked={cancelIncludeReason}
								class="mt-0.5 h-4 w-4 cursor-pointer rounded border-stone-300 text-ecohubs-dark focus:ring-ecohubs-dark"
							/>
							<span class="text-sm text-stone-800">
								<span class="font-medium">Include the reason in the email</span>
								<span class="block text-[13px] text-stone-500">
									The text above is added to the applicant's email.
								</span>
							</span>
						</label>
					{/if}

					{#if cancelError}
						<div
							class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
						>
							{cancelError}
						</div>
					{/if}
				</div>

				<div class="flex flex-wrap justify-end gap-2 border-t border-stone-100 px-6 py-4">
					<button
						type="button"
						class="btn-secondary"
						onclick={closeCancelModal}
						disabled={cancelSubmitting}
					>
						Back
					</button>
					<button
						type="button"
						class="inline-flex items-center justify-center gap-2 rounded-full border border-rose-700 bg-rose-700 px-5 py-2.5 text-sm font-medium whitespace-nowrap text-white transition-colors hover:border-rose-800 hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
						onclick={submitCancellation}
						disabled={cancelSubmitting || cancelReason.trim().length < CANCEL_REASON_MIN}
					>
						{#if cancelSubmitting}
							<Icon icon="tabler:loader-2" class="h-4 w-4 animate-spin" />
							Cancelling…
						{:else}
							<Icon icon="tabler:ban" class="h-4 w-4" />
							Cancel application
						{/if}
					</button>
				</div>
			</div>
		</div>
	{/if}
</div>
