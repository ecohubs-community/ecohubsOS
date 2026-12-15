/**
 * Membership policy — the single source of truth for every gate in the OS.
 *
 * Deliberately isomorphic: no `$lib/server` imports, no DB, no fetch, no
 * environment access. The server enforces from this module and the client
 * *explains* from it. Two copies of the number "level 1" is how the UI ends up
 * lying to members about what unlocks when.
 *
 * Server-side enforcement (throwing 401/403) belongs in
 * `$lib/server/membership.ts`. This module only decides and describes.
 *
 * The model is one **status** × three **roles**:
 *
 *   role   (Authentik)  none (= trial) | EcoHubs Member | EcoHubs Steward | EcoHubs Admin
 *   status (DB)         active | standby | exited
 */

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

/**
 * Authentik group names for the three defined roles.
 *
 * "Trial" is deliberately absent — a trial member is someone holding NONE of
 * these groups. There is no trial state to provision, backfill, or keep in sync,
 * and role/status can never contradict each other.
 */
export const ROLE_GROUPS = {
	member: 'EcoHubs Member',
	steward: 'EcoHubs Steward',
	admin: 'EcoHubs Admin'
} as const;

export type Role = 'trial' | 'member' | 'steward' | 'admin';

export type MembershipStatus = 'active' | 'standby' | 'exited';

/**
 * Ascending authority. Roles are **additive**: a steward also holds the Member
 * group, so voting rights follow from Member rather than being re-granted per
 * role, and dropping Steward leaves a working active member behind.
 */
const ROLE_RANK: Record<Role, number> = { trial: 0, member: 1, steward: 2, admin: 3 };

export function roleRank(role: Role): number {
	return ROLE_RANK[role];
}

export function isAtLeastRole(role: Role, minimum: Role): boolean {
	return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

/**
 * Parse the JSON-encoded group list stored on `user.groups`.
 *
 * Returns `[]` for null or malformed input — a member with unreadable groups
 * resolves to `trial`, which denies rather than grants.
 */
export function parseGroupsJson(raw: string | null | undefined): string[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

/**
 * Highest role implied by a set of Authentik group names. Unknown groups are
 * ignored, so grant groups (see `GRANT_GROUPS`) can live in the same list.
 */
export function resolveRole(groups: readonly string[]): Role {
	if (groups.includes(ROLE_GROUPS.admin)) return 'admin';
	if (groups.includes(ROLE_GROUPS.steward)) return 'steward';
	if (groups.includes(ROLE_GROUPS.member)) return 'member';
	return 'trial';
}

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

/**
 * Additive Authentik groups granted on request — the model for the plan's
 * "can request access to blog & newsletter writing, social media posting".
 * Each tool is requested independently.
 */
export const GRANT_GROUPS = {
	blog: 'EcoHubs Blog',
	newsletter: 'EcoHubs Newsletter',
	blueprint: 'EcoHubs Blueprint',
	social: 'EcoHubs Social'
} as const;

/** Everything gateable in the OS. One entry per thing a member can or cannot do. */
export type Capability =
	| 'os.access'
	| 'voting.view'
	| 'members.view'
	| 'proposal.vote'
	| 'proposal.create'
	| 'proposal.create.governance'
	| 'blog.write'
	| 'newsletter.write'
	| 'blueprint.admin'
	| 'social.post'
	| 'buddy.host'
	| 'rewards.grant'
	| 'onboarding.manage'
	| 'membership.exit'
	| 'admin.apps'
	| 'task.view'
	| 'task.take'
	| 'task.create'
	| 'task.review'
	| 'task.manage'
	| 'eco.spend'
	| 'thanks.hide';

export interface CapabilitySpec {
	/**
	 * Member-facing noun phrase used to build explanations. Written so that
	 * `` `${label} is …` `` reads naturally.
	 */
	readonly label: string;
	readonly minRole: Role;
	readonly statuses: readonly MembershipStatus[];
	/**
	 * Additive group required *on top of* `minRole`. Its absence is what makes
	 * an app render locked-with-a-request-button rather than disappearing.
	 */
	readonly grant?: string;
}

export const CAPABILITIES: Record<Capability, CapabilitySpec> = {
	// Standby members keep access so they have a route in to request
	// reactivation — but the shell they get is the gated reactivation screen,
	// not the desktop. See specs/membership-levels-roadmap.md §7.
	'os.access': {
		label: 'EcoHubs OS',
		minRole: 'trial',
		statuses: ['active', 'standby']
	},
	// Trial members see the Voting app read-only: they watch the community
	// decide, they just cannot vote or propose.
	'voting.view': { label: 'The Voting app', minRole: 'trial', statuses: ['active'] },
	// The members directory, profiles and contact requests. Trial members are
	// listed there too, so they can browse it from the start.
	'members.view': { label: 'The members directory', minRole: 'trial', statuses: ['active'] },
	'proposal.vote': { label: 'Voting', minRole: 'member', statuses: ['active'] },
	// Authoring splits by what a proposal can move. Members carry their own
	// operational ideas — the day-to-day, 3-day-vote decisions — straight into
	// the Voting app. Strategic and constitutional proposals change direction or
	// the rules themselves, so they stay with stewards and admins.
	'proposal.create': { label: 'Creating proposals', minRole: 'member', statuses: ['active'] },
	'proposal.create.governance': {
		label: 'Creating strategic and constitutional proposals',
		minRole: 'steward',
		statuses: ['active']
	},

	'blog.write': {
		label: 'Blog writing',
		minRole: 'member',
		statuses: ['active'],
		grant: GRANT_GROUPS.blog
	},
	'newsletter.write': {
		label: 'Newsletter writing',
		minRole: 'member',
		statuses: ['active'],
		grant: GRANT_GROUPS.newsletter
	},
	'blueprint.admin': {
		label: 'Blueprint admin access',
		minRole: 'member',
		statuses: ['active'],
		grant: GRANT_GROUPS.blueprint
	},
	'social.post': {
		label: 'Social media posting',
		minRole: 'member',
		statuses: ['active'],
		grant: GRANT_GROUPS.social
	},

	'buddy.host': { label: 'Hosting buddy calls', minRole: 'member', statuses: ['active'] },
	'rewards.grant': { label: 'Granting rewards', minRole: 'steward', statuses: ['active'] },
	'onboarding.manage': {
		label: 'The Member Onboarding app',
		minRole: 'steward',
		statuses: ['active']
	},
	'membership.exit': { label: 'Exiting members', minRole: 'steward', statuses: ['active'] },
	'admin.apps': { label: 'Admin apps', minRole: 'admin', statuses: ['active'] },

	// The task board. Trial members see and take tasks from day one: finishing
	// one is how they earn Level 1 and become a Member. Level rules on top of
	// these (who may review, take over, post steps) live in
	// `$lib/tasks/actions.ts`, never in `can()`.
	'task.view': { label: 'The task board', minRole: 'trial', statuses: ['active'] },
	'task.take': { label: 'Taking tasks', minRole: 'trial', statuses: ['active'] },
	'task.create': { label: 'Posting tasks', minRole: 'member', statuses: ['active'] },
	'task.review': { label: 'Checking finished tasks', minRole: 'member', statuses: ['active'] },
	'task.manage': { label: 'Managing tasks', minRole: 'steward', statuses: ['active'] },

	// Giving ECO you have: boosting a task and thanking someone. It only moves
	// ECO and never touches XP, so trial members can do it too.
	'eco.spend': { label: 'Giving ECO', minRole: 'trial', statuses: ['active'] },
	'thanks.hide': { label: 'Hiding a thank-you', minRole: 'steward', statuses: ['active'] }
};

// ---------------------------------------------------------------------------
// Proposal types
// ---------------------------------------------------------------------------

/**
 * The three proposal types, defined here rather than in the voting module so
 * that the authoring gate below is exhaustive over them. Voting *timings* for
 * each type live in `$lib/server/voting/periods.ts`, which re-exports this type.
 */
export type ProposalType = 'operational' | 'strategic' | 'constitutional';

/**
 * Which capability authoring a proposal of each type requires.
 *
 * Both gates are real: `proposal.create` decides whether someone may author at
 * all, and this decides what they may author. A member who picks
 * `constitutional` is refused with the steward-shaped message, not a generic
 * "you can't propose".
 */
export const PROPOSAL_TYPE_CAPABILITY: Record<ProposalType, Capability> = {
	operational: 'proposal.create',
	strategic: 'proposal.create.governance',
	constitutional: 'proposal.create.governance'
};

// ---------------------------------------------------------------------------
// The tuning surface
// ---------------------------------------------------------------------------

/**
 * Every threshold in one place. We are still learning which levels work for
 * what, so changing a number here must be enough to move the whole OS —
 * enforcement, UI copy, and unlock hints alike.
 */
export const POLICY = {
	levels: {
		/** trial → member. Applied automatically when ledger XP reaches this level. */
		memberFromLevel: 1,
		/** Eligibility to *request* steward. Never automatic — request + approval. */
		stewardMinLevel: 3,
		adminMinLevel: 3,
		/** Tasks marked "Some experience". */
		someExperience: 1,
		/** Tasks marked "Experienced Member". */
		experienced: 2,
		/** Checking someone's work, unless Steward or Admin. */
		review: 2,
		/** Posting a task with steps, unless Steward or Admin. */
		steps: 2,
		/** Offering to take over someone's late task. */
		takeover: 1
	},

	/** The task board. Times in days or hours, shares as fractions of the base ECO. */
	tasks: {
		/** Time to finish after taking, after a hand-over, and after changes are asked for. */
		daysToFinish: 7,
		/** What "Keep it for 3 more days" gives. */
		keepDays: 3,
		/** How long the assignee has to answer a takeover request. */
		takeoverAnswerHours: 24,
		/** How long an overdue task stays with its assignee before going back to the list. */
		releaseGraceHours: 48,
		/** Extra share of the base ECO for a first proof sent in on time. */
		onTimeBonus: 0.25,
		/** Share of the base ECO a late task loses, and a late give-back costs. */
		latePenalty: 0.1,
		/** A task with steps pays this share of its steps' base ECO once all are done. */
		groupBonus: 0.1,
		/** Tasks one person may hold at once (taken, overdue, needs changes). */
		maxInProgress: 3,
		minSteps: 2,
		maxSteps: 15,
		/** A proof waiting longer than this is an urgent to-do. */
		reviewUrgentDays: 3
	},

	/** ECO members put on a task for whoever finishes it. */
	boosts: {
		amounts: [25, 50, 100] as readonly number[]
	},

	/** Public thank-yous between members. */
	thanks: {
		amounts: [0, 10, 25, 50] as readonly number[],
		noteMax: 280,
		/** ECO one person may give as thanks in any 24 hours. */
		maxEcoPerDay: 100,
		/** Home shows the latest few of the last days; profiles keep them all. */
		homeDays: 14,
		homeCount: 5
	},

	/**
	 * Inactivity timers, in days. Downgrades are only ever *proposed* to a human.
	 *
	 * Nobody is exited straight from active. Both roles fall to standby first,
	 * and only the standby clock ends a membership — so every exit is preceded
	 * by a reversible state the member can ask their way out of. A member who
	 * drifts away therefore has 6 months, then a further 12, before anything is
	 * final.
	 */
	timers: {
		/** Trial → standby. Shortest, because trial is the probationary state. */
		trialToStandby: 90,
		/** Member → standby. Longer: an established member is given more room. */
		memberToStandby: 180,
		/** Standby → exited. Measures time *in standby*, not inactivity. */
		standbyToExited: 365,
		warnBeforeDays: [14, 7] as readonly number[]
	},

	/**
	 * Reward-granting guardrails.
	 *
	 * XP is a privilege-escalation path — it decides when a trial member becomes
	 * a full one — so a steward handing it out is doing something closer to
	 * granting rights than saying thank you. Hence the caps.
	 */
	grants: {
		/**
		 * XP awarded per unit of ECO. Matches Puckstack's task rewards, so the
		 * same contribution is worth the same wherever it is recognised. Stewards
		 * choose one number; this derives the other.
		 */
		ecoToXpRatio: 1.5,
		maxXpPerGrant: 100,
		/** Same cap for stewards and admins. */
		maxXpPerActorPerDay: 500,
		maxEcoPerGrant: 500,
		allowSelfGrant: false,
		/** XP is never taken away, and ECO deductions are policy-blocked too. */
		allowNegative: false
	},

	/**
	 * Which member-facing emails send themselves, and which wait for a steward.
	 *
	 * Default is `false` — draft it, badge it, let a person read it and press
	 * send. Membership messages land in someone's life at an awkward moment, and
	 * a human should have seen the wording before it goes.
	 *
	 * `true` is reserved for transactional mail a member is actively waiting on,
	 * where a delay would itself be the failure.
	 */
	emails: {
		autoSend: {
			/** Approved applicants are waiting on this to get in at all. */
			application_approved: true,
			/** A concern was raised — wording matters far too much to automate. */
			case_opened: false,
			/** The member is waiting, but a rejection needs a human's eye first. */
			reactivation_outcome: false,
			/** "We've missed you" — never worth sending without someone checking. */
			timer_warning: false
		}
	},

	/** Reactivation from standby. */
	reactivation: {
		/**
		 * `operational` is already exactly a 3-day majority vote with no
		 * deliberation and no ratification phase — no new voting config needed.
		 */
		proposalType: 'operational',
		cooldownDays: 30,
		/**
		 * Override of the normal resolver, which treats zero votes as `rejected`
		 * ("no mandate; status quo holds"). Correct for a policy proposal, wrong
		 * for a person: silence must not refuse a member who did nothing wrong.
		 */
		zeroVotesResult: 'needs_review' as const,
		/** A rejected member is never told the voters' reasons. */
		discloseVoterReasons: false
	},

	capabilities: CAPABILITIES
} as const;

/**
 * XP earned for a given ECO amount, at `POLICY.grants.ecoToXpRatio`.
 *
 * Shared by grants, videos and task sizes, so the same contribution is worth
 * the same wherever it is recognised. Rounds
 * half-up, matching what Puckstack actually awarded (475 ECO → 713 XP), and
 * clamps at zero.
 */
export function xpFromEco(eco: number): number {
	return Math.max(0, Math.round(eco * POLICY.grants.ecoToXpRatio));
}

const LEVEL_NAMES = ['Newcomer', 'Contributor', 'Experienced', 'Established'] as const;

/** What a level is called: 0 Newcomer … 4 and up Long-standing. */
export function levelName(level: number): string {
	if (!Number.isFinite(level) || level < 0) return LEVEL_NAMES[0];
	return LEVEL_NAMES[Math.floor(level)] ?? 'Long-standing';
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

export interface MemberContext {
	/** Raw Authentik group names, as stored in `user.groups`. */
	groups: readonly string[];
	status: MembershipStatus;
	/**
	 * Level from the member's ledger XP (`user.xp`), read with the user row.
	 */
	level: number;
}

export type DenyReason = 'needs_role' | 'needs_status' | 'needs_grant';

/**
 * How a *locked app* should surface. This governs the app grid and dock only —
 * in-app affordances (a disabled vote button) should always explain themselves
 * with `message`, which is the whole point of returning a reason rather than a
 * boolean.
 */
export type AppVisibility = 'hidden' | 'locked';

export interface CapabilityGranted {
	allowed: true;
}

export interface CapabilityDenied {
	allowed: false;
	reason: DenyReason;
	requiredRole: Role;
	currentRole: Role;
	/**
	 * Level at which this unlocks by itself, or null when it needs a
	 * human decision. Only Member is level-driven.
	 */
	unlockAtLevel: number | null;
	currentLevel: number;
	/** The additive group that is missing, when `reason === 'needs_grant'`. */
	missingGrant: string | null;
	appVisibility: AppVisibility;
	/** Member-facing explanation. Written once, here. */
	message: string;
}

export type CapabilityResult = CapabilityGranted | CapabilityDenied;

/**
 * The level that grants `role` automatically, or null when the role is
 * only reachable through a human decision.
 *
 * Only Member is level-driven. `stewardMinLevel` merely makes someone eligible
 * to *ask* — surfacing it as an unlock level would promise automation that does
 * not exist.
 */
function autoUnlockLevel(role: Role): number | null {
	return role === 'member' ? POLICY.levels.memberFromLevel : null;
}

function denialMessage(
	reason: DenyReason,
	spec: CapabilitySpec,
	ctx: MemberContext,
	unlockAtLevel: number | null
): string {
	const { label } = spec;

	if (reason === 'needs_status') {
		return ctx.status === 'exited'
			? 'Your EcoHubs membership has ended.'
			: `Your membership is on standby. Reactivate it to use ${lowerFirst(label)} again.`;
	}

	if (reason === 'needs_grant') {
		return `${label} is available to members on request.`;
	}

	// needs_role
	if (unlockAtLevel !== null) {
		return `${label} unlocks when you reach Level ${unlockAtLevel}. You're at Level ${ctx.level}.`;
	}

	if (spec.minRole === 'steward') {
		const eligible = ctx.level >= POLICY.levels.stewardMinLevel;
		return eligible
			? `${label} is open to stewards and admins. You meet the level requirement — ask an admin about becoming a steward.`
			: `${label} is open to stewards and admins.`;
	}

	return `${label} is limited to admins.`;
}

function lowerFirst(text: string): string {
	return text.charAt(0).toLowerCase() + text.slice(1);
}

function deny(
	reason: DenyReason,
	appVisibility: AppVisibility,
	spec: CapabilitySpec,
	currentRole: Role,
	ctx: MemberContext
): CapabilityDenied {
	const unlockAtLevel = reason === 'needs_role' ? autoUnlockLevel(spec.minRole) : null;
	return {
		allowed: false,
		reason,
		requiredRole: spec.minRole,
		currentRole,
		unlockAtLevel,
		currentLevel: ctx.level,
		missingGrant: reason === 'needs_grant' ? (spec.grant ?? null) : null,
		appVisibility,
		message: denialMessage(reason, spec, ctx, unlockAtLevel)
	};
}

/**
 * Decide whether `ctx` may exercise `capability`, and if not, why.
 *
 * Check order is load-bearing:
 *
 * 1. `exited` short-circuits everything. Because a trial member is defined by
 *    the ABSENCE of a role, an exited member whose Authentik groups were
 *    removed would otherwise resolve to `trial` and be handed trial access.
 * 2. Role before status. A standby *trial* member asking to vote is told the
 *    truth — they lack the role — rather than "reactivate to vote", which would
 *    imply reactivating is sufficient when it isn't.
 * 3. Status before grant, so a standby member isn't invited to request access to
 *    something their status blocks anyway.
 */
export function can(capability: Capability, ctx: MemberContext): CapabilityResult {
	const spec = CAPABILITIES[capability];
	const currentRole = resolveRole(ctx.groups);

	if (ctx.status === 'exited') {
		return deny('needs_status', 'hidden', spec, currentRole, ctx);
	}

	if (!isAtLeastRole(currentRole, spec.minRole)) {
		return deny('needs_role', 'hidden', spec, currentRole, ctx);
	}

	if (!spec.statuses.includes(ctx.status)) {
		return deny('needs_status', 'locked', spec, currentRole, ctx);
	}

	if (spec.grant && !ctx.groups.includes(spec.grant)) {
		return deny('needs_grant', 'locked', spec, currentRole, ctx);
	}

	return { allowed: true };
}

/** Convenience boolean for call sites that genuinely don't need the reason. */
export function allowed(capability: Capability, ctx: MemberContext): boolean {
	return can(capability, ctx).allowed;
}

/**
 * App-surface decision for `AppDefinition.requires`, collapsing the three-tier
 * visibility rule into one call for the dock and the All Apps grid.
 *
 * - `open`   — usable
 * - `locked` — shown with an explanation, and a Request access button when requestable
 * - `hidden` — absent from both dock and All Apps (e.g. trial members)
 */
export function appSurface(
	capability: Capability,
	ctx: MemberContext
): 'open' | 'locked' | 'hidden' {
	const result = can(capability, ctx);
	if (result.allowed) return 'open';
	return result.appVisibility;
}

/**
 * Whether a denial is one the member can do something about right now by asking
 * — i.e. drives the "Request access" button that prefills the feedback widget.
 */
export function isRequestable(result: CapabilityResult): boolean {
	return !result.allowed && result.reason === 'needs_grant';
}
