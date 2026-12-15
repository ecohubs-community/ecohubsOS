/**
 * The "what needs doing" lists on Home and on the Organization overview.
 *
 * Built from what the existing APIs already return, as plain functions so the
 * rules can be tested without a browser. Each item says what to do and links to
 * the page where it gets done. Nothing here is stored: an item disappears once
 * the underlying record says it is done, whoever did it.
 */

import { POLICY } from '$lib/policy';
import { when as whenText } from '$lib/tasks/words';

export type TodoKind =
	| 'vote'
	| 'application'
	| 'learn'
	| 'profile'
	| 'onboarding'
	| 'email'
	| 'contact'
	| 'task_review'
	| 'task_changes'
	| 'task_takeover'
	| 'task_overdue';

export interface Todo {
	id: string;
	kind: TodoKind;
	/** Short label above the title, e.g. "Vote · closes in 2 days". */
	kicker: string;
	title: string;
	detail: string;
	action: string;
	href: string;
	/** Marks things that are time-bound or that someone is waiting on. */
	urgent: boolean;
	/** Shown with an "Admin" tag on the overview. */
	adminOnly?: boolean;
	/** A contact request, answered inline on Home instead of on another page. */
	contact?: ContactTodoDetail;
}

export interface ContactTodoDetail {
	requestId: string;
	note: string;
	requester: {
		id: string;
		name: string;
		avatar: string | null;
		/** e.g. "Member · Valencia, Spain". */
		meta: string;
	};
}

const DAY = 86_400_000;

/** "today", "tomorrow", "in 3 days". */
export function closesIn(iso: string | null | undefined, now: Date = new Date()): string | null {
	if (!iso) return null;
	const ms = new Date(iso).getTime() - now.getTime();
	if (!Number.isFinite(ms)) return null;
	if (ms <= 0) return 'now';
	const days = Math.floor(ms / DAY);
	if (days === 0) return 'today';
	if (days === 1) return 'tomorrow';
	return `in ${days} days`;
}

/** "today", "yesterday", "3 days ago". */
export function daysAgo(iso: string | null | undefined, now: Date = new Date()): string | null {
	if (!iso) return null;
	const days = Math.floor((now.getTime() - new Date(iso).getTime()) / DAY);
	if (!Number.isFinite(days)) return null;
	if (days <= 0) return 'today';
	if (days === 1) return 'yesterday';
	return `${days} days ago`;
}

// ---------------------------------------------------------------------------
// Votes
// ---------------------------------------------------------------------------

export interface ProposalSummary {
	id: string;
	title: string;
	status: string;
	voteClosesAt: string | null;
	linkedApplicationId: string | null;
	userHasVoted: boolean;
}

/** Open proposals the member hasn't voted on, soonest deadline first. */
export function voteTodos(proposals: ProposalSummary[], now: Date = new Date()): Todo[] {
	return proposals
		.filter((p) => p.status === 'active' && !p.userHasVoted)
		.sort((a, b) => (a.voteClosesAt ?? '').localeCompare(b.voteClosesAt ?? ''))
		.map((p) => {
			const when = closesIn(p.voteClosesAt, now);
			const isApplication = !!p.linkedApplicationId;
			return {
				id: `vote:${p.id}`,
				kind: isApplication ? 'application' : 'vote',
				kicker: [isApplication ? 'Application' : 'Vote', when ? `closes ${when}` : null]
					.filter(Boolean)
					.join(' · '),
				title: p.title,
				detail: "You haven't voted on this yet.",
				action: 'Vote',
				href: `/votes?proposal=${encodeURIComponent(p.id)}`,
				urgent: when === 'today' || when === 'tomorrow' || when === 'now'
			};
		});
}

// ---------------------------------------------------------------------------
// Member's own things
// ---------------------------------------------------------------------------

export function learnTodo(next: { id: string; title: string } | null): Todo[] {
	if (!next) return [];
	return [
		{
			id: `learn:${next.id}`,
			kind: 'learn',
			kicker: 'Learn · next video',
			title: next.title,
			detail: 'A short video from the Wayfinder. Watching it earns XP and ECO.',
			action: 'Watch',
			href: '/learn',
			urgent: false
		}
	];
}

export function profileTodo(user: { avatar: string | null; bio: string | null }): Todo[] {
	const missing: string[] = [];
	if (!user.avatar) missing.push('a photo');
	if (!user.bio?.trim()) missing.push('a few lines about yourself');
	if (missing.length === 0) return [];
	return [
		{
			id: 'profile',
			kind: 'profile',
			kicker: 'Profile · unfinished',
			title: `Add ${missing.join(' and ')}`,
			detail: 'Other members see your profile next to your votes.',
			action: 'Finish profile',
			href: '/profile',
			urgent: false
		}
	];
}

// ---------------------------------------------------------------------------
// Contact requests
// ---------------------------------------------------------------------------

export interface IncomingContactRequest {
	id: string;
	note: string;
	/** ISO date the request closes on. */
	expiresAt: string;
	requester: { id: string; name: string; avatar: string | null; meta: string };
}

/**
 * Open contact requests waiting on the member. Hidden while the member's
 * contact setting isn't "Members who ask first"; their status doesn't change,
 * so they come back if the member switches back before they close.
 */
export function contactTodos(
	requests: IncomingContactRequest[],
	contactMode: string | null,
	formatDay: (iso: string) => string
): Todo[] {
	if (contactMode !== 'request') return [];
	return requests.map((r) => ({
		id: `contact:${r.id}`,
		kind: 'contact',
		kicker: `Contact request · closes ${formatDay(r.expiresAt)}`,
		title: `${r.requester.name} asked for your contact details`,
		detail: r.note,
		action: 'Answer',
		href: `/members/${encodeURIComponent(r.requester.id)}`,
		// Someone is waiting on an answer.
		urgent: true,
		contact: { requestId: r.id, note: r.note, requester: r.requester }
	}));
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export interface TaskTodoSummary {
	kind: 'task_review' | 'task_changes' | 'task_takeover' | 'task_overdue';
	taskId: string;
	title: string;
	/** Who did it (review) or who asked (takeover). */
	other: string | null;
	/** When it started waiting (review), or the deadline that matters. */
	at: string | null;
}

/**
 * Task to-dos, from what the server worked out for this member. The sidebar's
 * Tasks count is the number of these.
 */
export function taskTodos(
	items: TaskTodoSummary[],
	now: Date = new Date(),
	when: (iso: string) => string = (iso) => whenText(iso, now)
): Todo[] {
	return items.map((t) => {
		const href = `/tasks/${encodeURIComponent(t.taskId)}`;
		switch (t.kind) {
			case 'task_review': {
				const waited = t.at ? Math.floor((now.getTime() - new Date(t.at).getTime()) / DAY) : 0;
				const ago = daysAgo(t.at, now);
				return {
					id: `task-review:${t.taskId}`,
					kind: t.kind,
					kicker: ['Task · waiting for a check', ago ? `sent ${ago}` : null]
						.filter(Boolean)
						.join(' · '),
					title: `Check what ${t.other ?? 'someone'} did`,
					detail: t.title,
					action: 'Check it',
					href,
					urgent: waited > POLICY.tasks.reviewUrgentDays
				};
			}
			case 'task_changes':
				return {
					id: `task-changes:${t.taskId}`,
					kind: t.kind,
					kicker: 'Task · needs a few changes',
					title: t.title,
					detail: 'Someone asked for a few changes. Send it again when it is ready.',
					action: 'See the changes',
					href,
					urgent: false
				};
			case 'task_takeover':
				return {
					id: `task-takeover:${t.taskId}`,
					kind: t.kind,
					kicker: t.at ? `Task · answer by ${when(t.at)}` : 'Task · answer soon',
					title: `${t.other ?? 'Someone'} asked to take over`,
					detail: t.title,
					action: 'Answer',
					href,
					urgent: true
				};
			case 'task_overdue':
				return {
					id: `task-overdue:${t.taskId}`,
					kind: t.kind,
					kicker: 'Task · overdue',
					title: t.title,
					detail: 'Send in what you did, or give it back before it goes back to the list.',
					action: 'Open the task',
					href,
					urgent: true
				};
		}
	});
}

// ---------------------------------------------------------------------------
// Organization: onboarding board
// ---------------------------------------------------------------------------

export interface OnboardingCardSummary {
	id: string;
	fullName: string;
	stage: string;
	reminderSentAt: string | null;
	buddyCallInvitedAt: string | null;
	buddyCallAt: string | null;
	onboardingCompletedAt: string | null;
	lastLoginAt: string | null;
	standbyUntil: string | null;
	daysSinceAccepted: number | null;
}

/**
 * The cards on the onboarding board that need a steward. Same rules as the
 * board's own badge, so the overview and the board never disagree.
 */
export function onboardingTodos(cards: OnboardingCardSummary[], now: Date = new Date()): Todo[] {
	const out: Todo[] = [];
	for (const c of cards) {
		const href = `/org/onboarding?card=${encodeURIComponent(c.id)}`;
		if (c.stage === 'reminder' && !c.reminderSentAt) {
			out.push({
				id: `onb-remind:${c.id}`,
				kind: 'onboarding',
				kicker: `Onboarding · accepted ${c.daysSinceAccepted ?? 7} days ago`,
				title: `${c.fullName} hasn't logged in yet`,
				detail: 'More than a week since they were accepted. A personal note usually helps.',
				action: 'Send a reminder',
				href,
				urgent: true
			});
		} else if (c.stage === 'logged_in' && !c.buddyCallInvitedAt) {
			const finished = c.onboardingCompletedAt ? daysAgo(c.onboardingCompletedAt, now) : null;
			out.push({
				id: `onb-buddy:${c.id}`,
				kind: 'onboarding',
				kicker: finished ? `Onboarding · finished ${finished}` : 'Onboarding · logged in',
				title: `Organize a buddy call with ${c.fullName}`,
				detail: finished
					? 'They finished onboarding. Nobody has invited them to a call yet.'
					: "They've logged in. Nobody has invited them to a call yet.",
				action: 'Invite to a call',
				href,
				urgent: true
			});
		} else if (
			c.stage === 'standby' &&
			c.standbyUntil &&
			new Date(c.standbyUntil).getTime() <= now.getTime()
		) {
			out.push({
				id: `onb-standby:${c.id}`,
				kind: 'onboarding',
				kicker: 'Onboarding · standby date reached',
				title: `Check in with ${c.fullName}`,
				detail: 'They paused their onboarding until now. See whether they want to pick it up.',
				action: 'Open',
				href,
				urgent: false
			});
		}
	}
	return out;
}

// ---------------------------------------------------------------------------
// Organization: emails waiting for a person
// ---------------------------------------------------------------------------

export interface PendingEmailSummary {
	id: string;
	displayName: string;
	kind: string;
}

const EMAIL_LABEL: Record<string, { label: string; detail: string; urgent: boolean }> = {
	case_opened: {
		label: 'suspension notice',
		detail: "They're locked out and haven't been told why. Read it closely before sending.",
		urgent: true
	},
	reactivation_outcome: {
		label: 'reactivation result',
		detail: "The vote has closed. They can't see it, so this email is how they find out.",
		urgent: true
	},
	timer_warning: {
		label: 'inactivity nudge',
		detail: "Worth a glance: you may know why they've been quiet.",
		urgent: false
	}
};

export function emailTodos(emails: PendingEmailSummary[]): Todo[] {
	return emails.map((e) => {
		const meta = EMAIL_LABEL[e.kind] ?? {
			label: 'email',
			detail: 'Waiting for someone to read it.',
			urgent: false
		};
		return {
			id: `email:${e.id}`,
			kind: 'email',
			kicker: `Email waiting · ${meta.label}`,
			title: `Check the ${meta.label} for ${e.displayName}`,
			detail: meta.detail,
			action: 'Read and send',
			href: `/org/onboarding?email=${encodeURIComponent(e.id)}`,
			urgent: meta.urgent
		};
	});
}

export interface ApplicationSummary {
	id: string;
	fullName: string;
	status: string;
	votingResult: string | null;
	confirmationEmailSentAt: string | null;
}

/** Approved applicants still waiting for the email that lets them in. Admins send it. */
export function confirmationTodos(apps: ApplicationSummary[]): Todo[] {
	return apps
		.filter(
			(a) => a.status !== 'cancelled' && a.votingResult === 'approved' && !a.confirmationEmailSentAt
		)
		.map((a) => ({
			id: `confirm:${a.id}`,
			kind: 'email' as const,
			kicker: 'Application approved',
			title: `Send the confirmation email to ${a.fullName}`,
			detail: "They were voted in but haven't heard yet.",
			action: 'Open application',
			href: `/applications?application=${encodeURIComponent(a.id)}`,
			urgent: true,
			adminOnly: true
		}));
}

/** Urgent first, then in the order given. */
export function sortTodos(items: Todo[]): Todo[] {
	return items
		.map((item, i) => ({ item, i }))
		.sort((a, b) => Number(b.item.urgent) - Number(a.item.urgent) || a.i - b.i)
		.map(({ item }) => item);
}
