/**
 * Who may see a member's contact details, and who may ask for them.
 *
 * Isomorphic like `$lib/policy.ts`: no DB, no env, no fetch. The server decides
 * with these functions and the pages only describe the outcome. Counts that
 * these rules need (requests sent, open requests) are read from the database by
 * `$lib/server/contact-requests.ts`, inside the same transaction as the write,
 * and passed in.
 */

export type ContactMode = 'nobody' | 'request' | 'all';

export const CONTACT_MODES: readonly ContactMode[] = ['nobody', 'request', 'all'];

export function isContactMode(value: unknown): value is ContactMode {
	return typeof value === 'string' && (CONTACT_MODES as readonly string[]).includes(value);
}

export type RequestStatus = 'open' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | 'revoked';

export const CONTACT_LIMITS = {
	/** Requests one member may ever send to the same person, whatever the answers. */
	perPerson: 3,
	/** Requests one member may send in any 24 hours, to anyone. */
	perDay: 10,
	/** An unanswered request closes after this many days. */
	expiryDays: 30,
	noteMax: 600
} as const;

const DAY_MS = 86_400_000;

/** When an open request created at `createdAt` closes. */
export function requestExpiresAt(createdAt: Date): Date {
	return new Date(createdAt.getTime() + CONTACT_LIMITS.expiryDays * DAY_MS);
}

/** The cutoff before which open requests count as expired. */
export function expiryCutoff(now: Date = new Date()): Date {
	return new Date(now.getTime() - CONTACT_LIMITS.expiryDays * DAY_MS);
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

export interface ListingFields {
	membershipStatus: string | null;
	onboardingCompletedAt: Date | string | null;
}

/**
 * Whether a member appears in the directory: active, and finished onboarding.
 * Trial members are listed. Without the onboarding condition the directory
 * fills with empty profiles of people who never got past the first screen.
 */
export function isListed(u: ListingFields): boolean {
	return (u.membershipStatus ?? 'active') === 'active' && u.onboardingCompletedAt != null;
}

// ---------------------------------------------------------------------------
// Seeing contact details
// ---------------------------------------------------------------------------

export interface ContactViewer {
	id: string;
	listed: boolean;
}

export interface ContactOwner {
	id: string;
	contactMode: string | null;
	listed: boolean;
}

/**
 * Whether `viewer` may see `owner`'s contact details.
 *
 * `accepted` is whether an accepted request from viewer to owner exists. It
 * only counts while the owner's mode is `request`: a member who switches to
 * `nobody` hides their details from everyone, and the people they accepted see
 * them again if they switch back. There is no steward or admin override.
 */
export function canSeeContact(
	viewer: ContactViewer,
	owner: ContactOwner,
	{ accepted }: { accepted: boolean }
): boolean {
	if (viewer.id === owner.id) return true;
	if (!viewer.listed || !owner.listed) return false;
	switch (owner.contactMode) {
		case 'all':
			return true;
		case 'request':
			return accepted;
		default:
			return false;
	}
}

// ---------------------------------------------------------------------------
// Asking
// ---------------------------------------------------------------------------

export type RequestDenial =
	| 'self'
	| 'not_listed'
	| 'not_on_request'
	| 'open_exists'
	| 'per_person'
	| 'per_day';

export interface RequestCheck {
	requester: ContactViewer;
	owner: ContactOwner;
	/** An open request from requester to owner already exists. */
	hasOpen: boolean;
	/** Requests requester has ever sent owner, in any status. */
	sentToOwner: number;
	/** Requests requester sent to anyone in the last 24 hours. */
	sentLastDay: number;
}

export type RequestDecision =
	| { ok: true }
	| { ok: false; reason: RequestDenial; status: 403 | 409; message: string };

/**
 * Whether `requester` may send `owner` a request now.
 *
 * Every earlier request counts toward the per-person limit, withdrawn ones too:
 * otherwise send, withdraw, send again would put a new email in someone's inbox
 * each time.
 */
export function canRequest(c: RequestCheck): RequestDecision {
	if (c.requester.id === c.owner.id) {
		return { ok: false, reason: 'self', status: 409, message: "You can't ask yourself." };
	}
	if (!c.requester.listed || !c.owner.listed) {
		return {
			ok: false,
			reason: 'not_listed',
			status: 403,
			message: "This member isn't in the directory."
		};
	}
	if (c.owner.contactMode !== 'request') {
		return {
			ok: false,
			reason: 'not_on_request',
			status: 409,
			message: "This member doesn't take contact requests."
		};
	}
	if (c.hasOpen) {
		return {
			ok: false,
			reason: 'open_exists',
			status: 409,
			message: 'You already have a request waiting with this member.'
		};
	}
	if (c.sentToOwner >= CONTACT_LIMITS.perPerson) {
		return {
			ok: false,
			reason: 'per_person',
			status: 409,
			message: `You have asked this member ${CONTACT_LIMITS.perPerson} times, so you can't ask again.`
		};
	}
	if (c.sentLastDay >= CONTACT_LIMITS.perDay) {
		return {
			ok: false,
			reason: 'per_day',
			status: 409,
			message: `You have sent ${CONTACT_LIMITS.perDay} requests in the last 24 hours. Try again tomorrow.`
		};
	}
	return { ok: true };
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

export type RequestAction = 'accept' | 'decline' | 'withdraw' | 'revoke';

export const REQUEST_ACTIONS: readonly RequestAction[] = [
	'accept',
	'decline',
	'withdraw',
	'revoke'
];

export function isRequestAction(value: unknown): value is RequestAction {
	return typeof value === 'string' && (REQUEST_ACTIONS as readonly string[]).includes(value);
}

interface ActionRule {
	from: RequestStatus;
	to: RequestStatus;
	by: 'receiver' | 'requester';
}

const ACTION_RULES: Record<RequestAction, ActionRule> = {
	accept: { from: 'open', to: 'accepted', by: 'receiver' },
	decline: { from: 'open', to: 'declined', by: 'receiver' },
	withdraw: { from: 'open', to: 'withdrawn', by: 'requester' },
	// "Stop sharing". The requester is not told.
	revoke: { from: 'accepted', to: 'revoked', by: 'receiver' }
};

export type TransitionResult =
	| { ok: true; next: RequestStatus }
	| { ok: false; status: 403 | 409; message: string };

/** Whether `actorId` may apply `action` to a request, and the status it leads to. */
export function transition(
	req: { status: string; requesterId: string; receiverId: string },
	actorId: string,
	action: RequestAction
): TransitionResult {
	const rule = ACTION_RULES[action];
	const party = rule.by === 'receiver' ? req.receiverId : req.requesterId;
	if (actorId !== party) {
		return { ok: false, status: 403, message: "This request isn't yours to change." };
	}
	if (req.status !== rule.from) {
		return {
			ok: false,
			status: 409,
			message:
				rule.from === 'open'
					? 'This request has already been answered or has closed.'
					: "You aren't sharing with this member."
		};
	}
	return { ok: true, next: rule.to };
}

// ---------------------------------------------------------------------------
// What a profile shows the viewer about asking
// ---------------------------------------------------------------------------

/**
 * The state of the "Contact details on request" panel for one viewer.
 *
 * - `idle`: may ask
 * - `sent`: an open request is waiting
 * - `limit`: asked the maximum number of times
 * - `busy`: daily limit reached; may ask tomorrow
 */
export type AskState = 'idle' | 'sent' | 'limit' | 'busy';

export function askState(
	c: Pick<RequestCheck, 'hasOpen' | 'sentToOwner' | 'sentLastDay'>
): AskState {
	if (c.hasOpen) return 'sent';
	if (c.sentToOwner >= CONTACT_LIMITS.perPerson) return 'limit';
	if (c.sentLastDay >= CONTACT_LIMITS.perDay) return 'busy';
	return 'idle';
}

/**
 * How the directory card describes reaching someone. Never the details
 * themselves. Email is always among the channels (it falls back to the account
 * email), so a mode of `all` or `request` always has something to share.
 */
export function reachLabel(mode: string | null): string {
	if (mode === 'all') return 'Shares contact details';
	if (mode === 'request') return 'Contact details on request';
	return 'No contact details shared';
}
