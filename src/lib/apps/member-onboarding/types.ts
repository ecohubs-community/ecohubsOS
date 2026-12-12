export type Stage =
	| 'accepted'
	| 'reminder'
	| 'logged_in'
	| 'buddy_call'
	| 'complete'
	| 'standby'
	| 'dormant';

export interface OnboardingCard {
	id: string;
	email: string;
	fullName: string;
	applicationId: string | null;
	userId: string | null;
	stage: Stage;
	acceptedAt: string | null;
	lastLoginAt: string | null;
	reminderSentAt: string | null;
	buddyCallInvitedAt: string | null;
	buddyCallAt: string | null;
	buddyCallWith: string | null;
	buddyCallSkippedAt: string | null;
	dormantAt: string | null;
	standbyAt: string | null;
	standbyUntil: string | null;
	onboardingCompletedAt: string | null;
	avatarUrl: string | null;
	noteCount: number;
	daysSinceAccepted: number | null;
}

export interface OnboardingNote {
	id: string;
	text: string;
	createdBy: string | null;
	createdAt: string | null;
	updatedAt: string | null;
}

export interface OnboardingEvent {
	id: string;
	type: string;
	detail: string | null;
	actor: string | null;
	createdAt: string | null;
}

export interface EmailTemplate {
	subject: string;
	body: string;
}

export interface OnboardingDetail {
	id: string;
	email: string;
	fullName: string;
	applicationId: string | null;
	userId: string | null;
	stage: Stage;
	acceptedAt: string | null;
	reminderSentAt: string | null;
	reminderSentBy: string | null;
	buddyCallInvitedAt: string | null;
	buddyCallInvitedBy: string | null;
	buddyCallAt: string | null;
	buddyCallWith: string | null;
	buddyCallSkippedAt: string | null;
	buddyCallSkippedBy: string | null;
	dormantAt: string | null;
	dormantBy: string | null;
	standbyAt: string | null;
	standbyBy: string | null;
	standbyUntil: string | null;
	onboardingCompletedAt: string | null;
	onboardingStartedAt: string | null;
	avatarUrl: string | null;
	notes: OnboardingNote[];
	events: OnboardingEvent[];
	buddyCallTemplate: EmailTemplate;
	senderName: string;
}

// `badgeClass` / `dotClass` hold full literal Tailwind classes — Tailwind only
// generates classes it can find as complete strings in source, so these must
// never be built dynamically.
export const STAGE_META: Record<
	Stage,
	{ label: string; hint: string; badgeClass: string; dotClass: string }
> = {
	accepted: {
		label: 'Accepted',
		hint: 'No login yet. A reminder is due after 7 days.',
		badgeClass: 'bg-stone-200 text-stone-700',
		dotClass: 'bg-stone-400'
	},
	reminder: {
		label: 'Reminder sent',
		hint: 'Waiting for their first login.',
		badgeClass: 'bg-amber-100 text-amber-900',
		dotClass: 'bg-amber-500'
	},
	logged_in: {
		label: 'Logged in',
		hint: 'Setting up. Invite them to a buddy call.',
		badgeClass: 'bg-sky-100 text-sky-900',
		dotClass: 'bg-sky-500'
	},
	buddy_call: {
		label: 'Buddy call',
		hint: 'Invited. Log the call once it has happened.',
		badgeClass: 'bg-teal-100 text-teal-900',
		dotClass: 'bg-teal-500'
	},
	complete: {
		label: 'Settled in',
		hint: 'Onboarding done and the call held or skipped.',
		badgeClass: 'bg-emerald-100 text-ecohubs-dark',
		dotClass: 'bg-ecohubs-primary'
	},
	standby: {
		label: 'On standby',
		hint: 'Paused on purpose. They plan to come back.',
		badgeClass: 'bg-indigo-100 text-indigo-900',
		dotClass: 'bg-indigo-400'
	},
	dormant: {
		label: 'No response',
		hint: 'Set aside because they never engaged.',
		badgeClass: 'bg-stone-200 text-stone-700',
		dotClass: 'bg-stone-400'
	}
};

export const STAGE_ORDER: Stage[] = [
	'accepted',
	'reminder',
	'logged_in',
	'buddy_call',
	'complete',
	'standby',
	'dormant'
];

/** The five columns of the board. Standby and no-response sit apart, as "Parked". */
export const BOARD_COLUMNS = [
	'accepted',
	'reminder',
	'logged_in',
	'buddy_call',
	'complete'
] as const;
export const PARKED_STAGES = ['standby', 'dormant'] as const;

type CardLike = Pick<
	OnboardingCard,
	| 'stage'
	| 'reminderSentAt'
	| 'buddyCallInvitedAt'
	| 'buddyCallAt'
	| 'buddyCallSkippedAt'
	| 'standbyUntil'
>;

/**
 * Which column a card sits in. The server puts members who are past the 7-day
 * mark but not yet reminded in `reminder`; on the board they stay under
 * Accepted (with "Send a reminder" on the card) so the Reminder sent column
 * only holds people a reminder actually went to.
 */
export function boardColumn(card: Pick<OnboardingCard, 'stage' | 'reminderSentAt'>): Stage {
	if (card.stage === 'reminder' && !card.reminderSentAt) return 'accepted';
	return card.stage;
}

/**
 * The one thing a steward should do next for this member, if anything.
 * `urgent` follows the same rules as the Organization overview, so the two
 * never disagree about what needs someone.
 */
export function nextAction(card: CardLike): { label: string; urgent: boolean } | null {
	if (card.stage === 'reminder' && !card.reminderSentAt)
		return { label: 'Send a reminder', urgent: true };
	if (card.stage === 'logged_in' && !card.buddyCallInvitedAt)
		return { label: 'Invite to a buddy call', urgent: true };
	if (
		card.stage === 'buddy_call' &&
		card.buddyCallInvitedAt &&
		!card.buddyCallAt &&
		!card.buddyCallSkippedAt
	)
		return { label: 'Log the call', urgent: false };
	if (standbyFollowUpDue(card.stage, card.standbyUntil))
		return { label: 'Check in with them', urgent: true };
	return null;
}

/** "today", "yesterday", "3 days ago" or "on Dec 2, 2026", for use mid-sentence. */
export function agoPhrase(iso: string | null | undefined): string {
	if (!iso) return '';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	const diffDays = Math.floor((Date.now() - d.getTime()) / 86_400_000);
	if (diffDays <= 0) return 'today';
	if (diffDays === 1) return 'yesterday';
	if (diffDays < 14) return `${diffDays} days ago`;
	return `on ${fmtDate(iso)}`;
}

/** One short line under the member's name on a board card. */
export function cardSummary(card: OnboardingCard): string {
	const ago = agoPhrase;
	switch (card.stage) {
		case 'accepted':
			return card.acceptedAt ? `Accepted ${ago(card.acceptedAt)}.` : 'Accepted.';
		case 'reminder':
			if (!card.reminderSentAt)
				return `Accepted ${ago(card.acceptedAt) || 'over a week ago'}. No login yet.`;
			return `Reminded ${ago(card.reminderSentAt)}.`;
		case 'logged_in':
			if (card.onboardingCompletedAt)
				return `Finished onboarding ${ago(card.onboardingCompletedAt)}.`;
			if (card.lastLoginAt) return `Last logged in ${ago(card.lastLoginAt)}.`;
			return 'Has an account now.';
		case 'buddy_call': {
			let s: string;
			if (card.buddyCallAt)
				s = `Call held ${ago(card.buddyCallAt)}${card.buddyCallWith ? ` with ${card.buddyCallWith}` : ''}.`;
			else if (card.buddyCallSkippedAt) s = 'Call marked not needed.';
			else s = `Invited ${ago(card.buddyCallInvitedAt)}.`;
			if ((card.buddyCallAt || card.buddyCallSkippedAt) && !card.onboardingCompletedAt)
				s += ' Still finishing onboarding.';
			return s;
		}
		case 'complete':
			return card.onboardingCompletedAt ? `Done ${ago(card.onboardingCompletedAt)}.` : 'Done.';
		case 'standby':
			if (standbyFollowUpDue(card.stage, card.standbyUntil))
				return 'Their follow-up date has come.';
			if (card.standbyUntil) return `Back on ${fmtDate(card.standbyUntil)}.`;
			return card.standbyAt ? `Paused ${ago(card.standbyAt)}.` : 'Paused.';
		case 'dormant':
			return card.dormantAt ? `Set aside ${ago(card.dormantAt)}.` : 'Set aside.';
	}
}

/** True when an on-standby card's follow-up date has arrived (time to check in). */
export function standbyFollowUpDue(stage: Stage, standbyUntil: string | null | undefined): boolean {
	if (stage !== 'standby' || !standbyUntil) return false;
	const d = new Date(standbyUntil);
	return !Number.isNaN(d.getTime()) && d.getTime() <= Date.now();
}

/** Format an ISO date as a short local date, or a fallback. */
export function fmtDate(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Relative "x days ago" style used across the existing apps. */
export function fmtRelative(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	const diffDays = Math.floor((Date.now() - d.getTime()) / 86_400_000);
	if (diffDays <= 0) return 'Today';
	if (diffDays === 1) return 'Yesterday';
	if (diffDays < 7) return `${diffDays} days ago`;
	return d.toLocaleDateString();
}

// --- Drafted member emails ---------------------------------------------------

export interface DraftEmail {
	id: string;
	userId: string;
	email: string;
	displayName: string;
	kind: string;
	subject: string;
	body: string;
	relatedId: string | null;
	createdAt: string | null;
}

/**
 * Presentation per draft kind, plus the order they demand attention in.
 *
 * `urgency` sorts the queue: a suspension notice should not sit behind three
 * "we've missed you" nudges, because the member it concerns is locked out and
 * waiting to hear from a person.
 */
export const EMAIL_KIND_META: Record<
	string,
	{ label: string; icon: string; toneClass: string; urgency: number; hint: string }
> = {
	case_opened: {
		label: 'Suspension notice',
		icon: 'tabler:alert-triangle',
		toneClass: 'bg-rose-50 text-rose-800 border-rose-200',
		urgency: 0,
		hint: 'They are locked out and have not been told why. Read this closely before sending.'
	},
	reactivation_outcome: {
		label: 'Reactivation result',
		icon: 'tabler:gavel',
		toneClass: 'bg-indigo-50 text-indigo-900 border-indigo-200',
		urgency: 1,
		hint: 'The vote has closed. They cannot see it, so this is how they find out.'
	},
	timer_warning: {
		label: 'Inactivity nudge',
		icon: 'tabler:clock-exclamation',
		toneClass: 'bg-amber-50 text-amber-900 border-amber-200',
		urgency: 2,
		hint: 'Worth a glance. You may know why they have been quiet.'
	}
};

export function emailKindMeta(kind: string) {
	return (
		EMAIL_KIND_META[kind] ?? {
			label: kind,
			icon: 'tabler:mail',
			toneClass: 'bg-stone-50 text-stone-700 border-stone-200',
			urgency: 3,
			hint: ''
		}
	);
}

/**
 * The text to show for a 409 from the reminder / buddy-call endpoints. The
 * server sends `{ message, by, at }`; the date is re-formatted here so it reads
 * in the steward's own time zone, like every other date on the board.
 */
export function alreadyDoneMessage(data: {
	message?: string;
	by?: string | null;
	at?: string | null;
}): string {
	if (data.at && !Number.isNaN(new Date(data.at).getTime()))
		return `Already done by ${data.by ?? 'another steward'} on ${fmtDate(data.at)}.`;
	return data.message || 'Someone else already did this.';
}
