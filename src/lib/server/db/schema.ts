import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { TASK_AUDIENCES, TASK_REVIEW_DECISIONS, TASK_STATES } from '../../tasks/types';

// BetterAuth user table with extended fields
export const user = sqliteTable('user', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),

	// BetterAuth standard fields
	name: text('name').notNull(),
	email: text('email').notNull().unique(),
	emailVerified: integer('email_verified', { mode: 'boolean' }).default(false),
	image: text('image'),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),

	// Authentik-specific fields
	authentikId: text('authentik_id').unique(),
	groups: text('groups'), // JSON array of group names
	roles: text('roles'), // JSON array of role names

	// Wallet connection (post-auth onboarding)
	walletAddress: text('wallet_address').unique(),
	walletConnectedAt: integer('wallet_connected_at', { mode: 'timestamp' }),

	// Safe owner proposal tracking
	safeProposalTxHash: text('safe_proposal_tx_hash'),
	safeOwnerStatus: text('safe_owner_status'), // 'pending' | 'confirmed' | 'executed' | 'delegate_added' | null
	safeRole: text('safe_role').default('owner'), // 'owner' | 'proposer'
	safeRoleStatus: text('safe_role_status'),

	// Offcoin / Puckstack connection
	// Unique: one Offcoin member per account. Without this three accounts shared
	// one link, so grants, exits and level gates all followed the wrong member.
	// Nullable, and SQLite treats NULLs as distinct, so unlinked accounts are fine.
	puckstackUserId: text('puckstack_user_id').unique(),
	// Active Puckstack invitation token while onboarding is in progress.
	// Persisted across sessions so the verify step still works when the
	// user closes the PuckstackSignup window between handleJoin and accept.
	// Cleared once `puckstackUserId` is set.
	puckstackInviteToken: text('puckstack_invite_token'),

	// Discord link, written by the Discord OAuth callback. The id is what exit
	// uses to strip the role. `discordConnectedAt` is set only once the Member
	// role was actually granted — it, not the client, is what completes the
	// `discord-connect` onboarding step.
	discordUserId: text('discord_user_id'),
	discordConnectedAt: integer('discord_connected_at', { mode: 'timestamp' }),

	// Profile fields (user-editable)
	displayName: text('display_name'),
	avatar: text('avatar'),
	bio: text('bio'),
	languages: text('languages'),
	location: text('location'),
	contribution: text('contribution'),
	showOnWebsite: integer('show_on_website', { mode: 'boolean' }).default(true),

	// Directory profile (drizzle/0006). The JSON columns hold arrays of fixed ids
	// or short strings; `$lib/server/profile-fields.ts` validates every write and
	// `$lib/profile-options.ts` lists the fixed options.
	whyJoined: text('why_joined'),
	timePerWeek: text('time_per_week'),
	experienceAreas: text('experience_areas'), // JSON: area ids
	experienceCustom: text('experience_custom'), // JSON: member's own tags
	hopingToLearn: text('hoping_to_learn'),
	profileValues: text('profile_values'), // JSON: up to 3 value labels
	projects: text('projects'), // JSON: up to 5 { title, description, url }

	// Contact details and who may see them ('nobody' | 'request' | 'all'). The
	// rule is `canSeeContact` in `$lib/contact.ts`; pages decide on the server
	// and never send these to a browser that may not see them.
	contactMode: text('contact_mode').notNull().default('nobody'),
	// NULL means the account email.
	contactEmail: text('contact_email'),
	discordUsername: text('discord_username'),
	whatsapp: text('whatsapp'),
	telegram: text('telegram'),

	// Onboarding progress (JSON: Record<string, string> mapping substepId -> ISO timestamp)
	onboardingProgress: text('onboarding_progress'),

	// "Immediate Contributions" card completion (JSON: Record<string, string>
	// mapping contribution item id -> ISO timestamp). Separate from onboarding.
	contributionProgress: text('contribution_progress'),

	// Onboarding lifecycle timestamps
	onboardingStartedAt: integer('onboarding_started_at', { mode: 'timestamp' }),
	onboardingCompletedAt: integer('onboarding_completed_at', { mode: 'timestamp' }),

	// Welcome video — set once the member watches ≥90% of the intro
	// presentation in Wayfinder. Drives the auto-opening Wayfinder window, the
	// dock pin, and the "watched" column in the Members app. Kept alongside the
	// `wayfinder_watches` row for the welcome video so members who watched it
	// before Wayfinder existed keep their credit. Null = not yet watched.
	introWatchedAt: integer('intro_watched_at', { mode: 'timestamp' }),

	// Personal buddy-call scheduling URL (e.g. Cal.com / Calendly). Surfaced and
	// editable only for stewards/admins; used to pre-fill the buddy-call invite email.
	meetingSchedulingUrl: text('meeting_scheduling_url'),

	// --- Membership status ---------------------------------------------------
	// Orthogonal to *role*, which lives in Authentik groups (see $lib/policy).
	// A member is `trial` by holding no role group; that is not a status.
	// 'active' | 'standby' | 'exited'
	membershipStatus: text('membership_status').notNull().default('active'),
	membershipStatusSince: integer('membership_status_since', { mode: 'timestamp' }),
	// Reason text captured when a member requests standby, and when they exit.
	// Voters' reasons on a reactivation vote are deliberately NOT stored here —
	// a rejected member is never told why.
	standbyReason: text('standby_reason'),
	exitReason: text('exit_reason'),

	// --- Participation -------------------------------------------------------
	// When this member last did something that counts as taking part. Drives the
	// inactivity timers, which is why it is stored rather than derived: sessions
	// are pruned, so `max(session.createdAt)` cannot answer "active in the last
	// 12 months". Only ever moves forward.
	lastParticipationAt: integer('last_participation_at', { mode: 'timestamp' }),
	// What that most recent signal was — see PARTICIPATION_SOURCES.
	lastParticipationSource: text('last_participation_source'),
	// When we last asked Puckstack about this member's task activity. Throttles
	// the sync: without it, a steward opening the review queue would fan out one
	// HTTP call per member on every page load.
	puckstackActivitySyncedAt: integer('puckstack_activity_synced_at', { mode: 'timestamp' }),

	// --- Ledger totals -------------------------------------------------------
	// Cached sums of this member's `ledger_entries`, written in the same
	// transaction as every ledger row ($lib/server/ledger.ts). Level is
	// computed from `xp` and never stored.
	eco: integer('eco').notNull().default(0),
	xp: integer('xp').notNull().default(0),

	// --- Offcoin snapshot (legacy) -------------------------------------------
	// Nothing reads or writes these any more (the importer reads Offcoin's own
	// tables). Kept only until they are dropped, one release after the Offcoin
	// code is removed.
	offcoinMemberId: text('offcoin_member_id'),
	offcoinXp: integer('offcoin_xp'),
	offcoinEco: integer('offcoin_eco'),
	offcoinLevel: integer('offcoin_level'),
	offcoinSyncedAt: integer('offcoin_synced_at', { mode: 'timestamp' })
});

// Which Wayfinder videos a member has finished. One row per (member, video) —
// the row's existence *is* the "watched" flag, so re-watching never moves the
// timestamp and the learning-path percentage cannot double-count.
//
// `videoId` is deliberately a plain string rather than a foreign key: the
// catalogue lives in code ($lib/wayfinder/videos.ts), not in the database, so a
// video can be added or retired without a migration. Rows for a retired video
// simply stop matching the catalogue and drop out of the percentage.
//
// The welcome video is the one exception: it predates this table, so it is also
// mirrored onto `user.introWatchedAt`. See $lib/server/wayfinder.ts.
export const wayfinderWatches = sqliteTable(
	'wayfinder_watches',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		videoId: text('video_id').notNull(),
		watchedAt: integer('watched_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),

		// --- Reward ----------------------------------------------------------
		// Watching a video earns ECO and XP once, ever. The unique index above
		// makes the row itself the claim ticket, and these two timestamps split
		// that claim into its two halves:
		//
		//   rewardClaimedAt — taken by an update conditional on it still being
		//     null. Whoever wins that update owns the payout; everyone else sees
		//     the row already claimed and stops. This is what stops a
		//     double-click, two tabs, or a retried request from paying twice.
		//   rewardedAt — set in the same transaction as the claim and the
		//     ledger entry, so a payout either lands whole or not at all. A row
		//     claimed but not rewarded can only be left over from the Offcoin
		//     era, when the payout was two remote calls.
		rewardClaimedAt: integer('reward_claimed_at', { mode: 'timestamp' }),
		rewardedAt: integer('rewarded_at', { mode: 'timestamp' }),
		/** What was actually paid, which may differ from today's catalogue value. */
		rewardEco: integer('reward_eco'),
		rewardXp: integer('reward_xp'),
		/** Legacy: Offcoin transaction ids from before the local ledger. */
		offcoinEcoTxId: text('offcoin_eco_tx_id'),
		offcoinXpTxId: text('offcoin_xp_tx_id')
	},
	(table) => ({
		uniqueWatchPerUser: uniqueIndex('wayfinder_watches_user_video_unique').on(
			table.userId,
			table.videoId
		)
	})
);

export const LEDGER_KINDS = [
	'task_reward',
	'task_penalty',
	'group_bonus',
	'grant',
	'video',
	'boost',
	'boost_payout',
	'boost_refund',
	'thanks',
	'import',
	'adjustment'
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

// Every ECO and XP change, append-only. See $lib/server/ledger.ts.
//
// `source_type` / `source_id` name the event that caused the change — the
// grant row, the watch row, the exit's membership event, the Offcoin
// transaction — never just the thing it was about. The unique index then
// makes a repeated event a true duplicate, so a payout cannot land twice.
export const ledgerEntries = sqliteTable(
	'ledger_entries',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Signed. */
		eco: integer('eco').notNull().default(0),
		/** Signed. */
		xp: integer('xp').notNull().default(0),
		kind: text('kind', { enum: LEDGER_KINDS }).notNull(),
		sourceType: text('source_type').notNull(),
		sourceId: text('source_id').notNull(),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		reason: text('reason'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		sourceUnique: uniqueIndex('ledger_entries_source_unique').on(
			table.kind,
			table.sourceType,
			table.sourceId,
			table.userId
		),
		userCreated: index('ledger_entries_user_created').on(table.userId, table.createdAt)
	})
);

// Audit trail for every membership role/status transition. Append-only —
// downgrades are proposed by a timer but always applied by a human, and this is
// the record of who decided what, and why.
export const membershipEvents = sqliteTable('membership_events', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	// Role is resolved from Authentik groups, so it is recorded here as text
	// rather than referenced: 'trial' | 'member' | 'steward' | 'admin'.
	fromRole: text('from_role'),
	toRole: text('to_role'),
	fromStatus: text('from_status'),
	toStatus: text('to_status'),
	reason: text('reason'),
	// Null for system-applied transitions (e.g. the automatic Level 1 promotion).
	actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// Proposed membership downgrades awaiting a human decision.
//
// A timer elapsing creates a row here; it never changes a membership. Nothing
// in this system removes someone's access without a steward or admin acting.
export const membershipReviews = sqliteTable(
	'membership_reviews',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		// 'trial_to_standby' | 'member_to_standby' | 'standby_to_exited'
		kind: text('kind').notNull(),
		fromStatus: text('from_status').notNull(),
		toStatus: text('to_status').notNull(),
		// The evidence, snapshotted at proposal time so the queue still explains
		// itself after the member acts again.
		reason: text('reason').notNull(),
		daysElapsed: integer('days_elapsed').notNull(),
		thresholdDays: integer('threshold_days').notNull(),
		// 'pending' | 'applied' | 'dismissed'
		status: text('status').notNull().default('pending'),
		resolvedAt: integer('resolved_at', { mode: 'timestamp' }),
		resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
		resolutionNote: text('resolution_note'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		// At most one pending review per member. Without this, every evaluator run
		// would pile up a duplicate for the same elapsed timer.
		uniquePending: uniqueIndex('membership_reviews_pending_unique')
			.on(table.userId)
			.where(sql`status = 'pending'`)
	})
);

// Advance warnings sent before a membership timer elapses.
//
// Keyed by *cycle* rather than just member + mark: `cycleAnchor` is the
// timestamp the countdown is measured from, so a member who goes quiet, is
// warned, participates again, and later goes quiet once more gets a fresh set
// of warnings — their new activity moves the anchor, making it a new cycle.
export const membershipWarnings = sqliteTable(
	'membership_warnings',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		// Days before the threshold this warning represents (see POLICY.timers).
		daysBefore: integer('days_before').notNull(),
		// Start of the countdown this warning belongs to.
		cycleAnchor: integer('cycle_anchor', { mode: 'timestamp' }).notNull(),
		// 'trial_to_standby' | 'member_to_standby' | 'standby_to_exited'
		kind: text('kind').notNull(),
		// True when this mark produced a draft for a steward to review; false when
		// the mark was reached but a more urgent one superseded it. Deliberately
		// not called "sent" — warnings are drafted into the member email queue, so
		// whether one actually reached the member is that queue's business, not
		// this table's.
		drafted: integer('drafted', { mode: 'boolean' }).notNull().default(true),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		uniquePerCycle: uniqueIndex('membership_warnings_cycle_unique').on(
			table.userId,
			table.daysBefore,
			table.cycleAnchor
		)
	})
);

// Disciplinary cases — "broke participation rules".
//
// A steward opens a case, which suspends the member to standby immediately.
// That is protective and reversible; it is not the removal. Making it permanent
// requires a community vote, which is the only thing that can trigger an exit.
//
// The evidence and the summary are separate on purpose. A case often involves
// someone else who was harmed, and their account of it must not be broadcast to
// the whole community — voters see `publicSummary`, stewards see `privateNotes`.
export const membershipCases = sqliteTable('membership_cases', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	openedBy: text('opened_by').references(() => user.id, { onDelete: 'set null' }),
	/** Shown to voters. Written to be readable without exposing anyone. */
	publicSummary: text('public_summary').notNull(),
	/** Stewards and admins only. Never rendered to the community or the subject. */
	privateNotes: text('private_notes'),
	/** The vote deciding it. Null only between opening and proposal creation. */
	proposalId: text('proposal_id').references(() => proposals.id, { onDelete: 'set null' }),
	// 'voting' | 'exited' | 'dismissed' | 'withdrawn' | 'needs_review'
	status: text('status').notNull().default('voting'),
	/** Status the member held before suspension, so a dismissal can restore it. */
	previousStatus: text('previous_status').notNull(),
	resolvedAt: integer('resolved_at', { mode: 'timestamp' }),
	resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// Outbound member email awaiting a human decision.
//
// The rule this table exists to enforce: **nothing reaches a member's inbox
// without a steward choosing to send it.** The system drafts, a person reviews,
// edits if the wording needs it, and sends — or dismisses it as unnecessary.
//
// A small number of transactional emails are exempt (the welcome mail when an
// application is approved); those still send directly and never appear here.
// See POLICY.emails.
export const memberEmails = sqliteTable('member_emails', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	/** Recipient address captured at draft time, so an exit cannot orphan it. */
	email: text('email').notNull(),
	/** Which template drafted this — see POLICY.emails.kinds. */
	kind: text('kind').notNull(),
	/** Editable before sending: delicate messages often need a human's wording. */
	subject: text('subject').notNull(),
	body: text('body').notNull(),
	// 'pending' | 'sent' | 'dismissed' | 'failed'
	status: text('status').notNull().default('pending'),
	/** Case, proposal or review this was drafted for — for dedupe and context. */
	relatedId: text('related_id'),
	sentAt: integer('sent_at', { mode: 'timestamp' }),
	sentBy: text('sent_by').references(() => user.id, { onDelete: 'set null' }),
	/** Why a steward decided not to send it. */
	dismissedReason: text('dismissed_reason'),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// XP/ECO grants made by stewards and admins.
//
// Who gave what, to whom, and why. The matching ledger entry (source
// `reward_grant`, this row's id) is written in the same transaction.
export const rewardGrants = sqliteTable('reward_grants', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	recipientUserId: text('recipient_user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	/** Who granted it. Never null — an unattributed grant is not auditable. */
	actorUserId: text('actor_user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'restrict' }),
	eco: integer('eco').notNull(),
	xp: integer('xp').notNull(),
	/** Why. Required — this is what makes the Discord post meaningful. */
	reason: text('reason').notNull(),
	/** Legacy: Offcoin transaction ids from before the local ledger. */
	offcoinEcoTxId: text('offcoin_eco_tx_id'),
	offcoinXpTxId: text('offcoin_xp_tx_id'),
	/** Set when the transparency post reached Discord. */
	announcedAt: integer('announced_at', { mode: 'timestamp' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// BetterAuth session table
export const session = sqliteTable('session', {
	id: text('id').primaryKey(),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	token: text('token').notNull().unique(),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	ipAddress: text('ip_address'),
	userAgent: text('user_agent')
});

// BetterAuth account table (for OAuth providers)
export const account = sqliteTable('account', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	accountId: text('account_id').notNull(),
	providerId: text('provider_id').notNull(),
	accessToken: text('access_token'),
	refreshToken: text('refresh_token'),
	accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp' }),
	refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp' }),
	scope: text('scope'),
	idToken: text('id_token'),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// BetterAuth verification table
export const verification = sqliteTable('verification', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	identifier: text('identifier').notNull(),
	value: text('value').notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

export const proposals = sqliteTable('proposals', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),

	// 'operational' | 'strategic' | 'constitutional'
	type: text('type').notNull(),

	title: text('title').notNull(),
	body: text('body').notNull(),

	// The motion: the exact wording being agreed to, as opposed to `body`, which
	// describes what the proposal is *about*. Nullable because not every vote
	// carries one — a "should we explore X?" proposal has nothing to ratify
	// verbatim. System-generated proposals never set it.
	motion: text('motion'),

	// nullable for system-generated proposals
	authorUserId: text('author_user_id').references(() => user.id, { onDelete: 'set null' }),

	// JSON array of tags (lower-kebab-case, max 5 — enforced in code)
	tags: text('tags').notNull().default('[]'),

	// Registry key in CHOICE_SETS — kept for traceability
	choiceSetKey: text('choice_set_key').notNull(),
	// JSON array snapshot of choices at creation time
	choices: text('choices').notNull(),

	// 'majority' | 'supermajority'
	threshold: text('threshold').notNull(),

	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	voteOpensAt: integer('vote_opens_at', { mode: 'timestamp' }).notNull(),
	voteClosesAt: integer('vote_closes_at', { mode: 'timestamp' }).notNull(),
	ratificationEndsAt: integer('ratification_ends_at', { mode: 'timestamp' }),

	// 'deliberating' | 'active' | 'closed' | 'ratifying' | 'ratified' | 'withdrawn'
	status: text('status').notNull().default('deliberating'),

	// 'approved' | 'rejected' | 'needs_review' | 'tied' | null (while open)
	result: text('result'),

	// JSON array of statuses already announced — idempotency for Discord
	discordNotifiedTransitions: text('discord_notified_transitions').notNull().default('[]'),

	// Unique link to triggering entity (one system proposal per application/draft)
	linkedApplicationId: text('linked_application_id').unique(),
	linkedBlogDraftId: text('linked_blog_draft_id').unique()
});

export const proposalVotes = sqliteTable(
	'proposal_votes',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		proposalId: text('proposal_id')
			.notNull()
			.references(() => proposals.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		choice: text('choice').notNull(),
		reason: text('reason'),
		votedAt: integer('voted_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		uniqueVotePerUser: uniqueIndex('proposal_votes_proposal_user_unique').on(
			table.proposalId,
			table.userId
		)
	})
);

export const applications = sqliteTable('applications', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	// 'membership' (the original application) | 'reactivation' (a standby member
	// asking to come back). Both run through the same review + vote machinery,
	// but they must stay distinguishable — see getMembershipVisibility, whose
	// cutoff is anchored to the caller's own *membership* application.
	type: text('type').notNull().default('membership'),
	// Core identifying fields (kept for querying)
	fullName: text('full_name').notNull(),
	email: text('email').notNull(),
	// All form data stored as JSON (supports all 41+ fields)
	formData: text('form_data').notNull(),
	// Administrative fields
	status: text('status').notNull().default('pending'), // pending, proposal_created, approved, rejected, cancelled
	submittedAt: text('submitted_at')
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	snapshotProposalId: text('snapshot_proposal_id'),
	snapshotProposalLink: text('snapshot_proposal_link'),
	aiRecommendation: text('ai_recommendation'),
	confirmationEmailSentAt: text('confirmation_email_sent_at'),
	rejectionEmailSentAt: text('rejection_email_sent_at'),
	// Admin cancellation (soft-delete) — visible in MembershipManager and surfaced on the
	// linked proposal's withdrawal callout for member transparency.
	cancelledAt: text('cancelled_at'),
	cancellationReason: text('cancellation_reason'),
	cancelledBy: text('cancelled_by')
});

// Member feedback / technical reports. Members submit and see only their own;
// admins review all and mark items acknowledged.
export const feedback = sqliteTable('feedback', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	title: text('title').notNull(),
	message: text('message').notNull(),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	acknowledgedAt: integer('acknowledged_at', { mode: 'timestamp' }),
	acknowledgedBy: text('acknowledged_by').references(() => user.id, { onDelete: 'set null' })
});

// Member onboarding journey tracking — steward/admin tooling powering the
// "Member Onboarding" kanban app. One row per accepted member, bridging an
// accepted application (pre-account) to a user (post-login) via email. The
// kanban stage is DERIVED (never stored) from these timestamps + the linked
// user, so the board can never drift out of sync with reality.
export const memberOnboarding = sqliteTable(
	'member_onboarding',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		// Source application (nullable; one onboarding row per application).
		applicationId: text('application_id').references(() => applications.id, {
			onDelete: 'set null'
		}),
		// Linked once an account with the same email appears (lazy, on board load).
		userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
		// Stable join key between application and user.
		email: text('email').notNull(),
		// Denormalized — needed for display before a user row exists.
		fullName: text('full_name').notNull(),
		// Manual reminder email (sent to members who never logged in).
		reminderSentAt: integer('reminder_sent_at', { mode: 'timestamp' }),
		reminderSentBy: text('reminder_sent_by').references(() => user.id, { onDelete: 'set null' }),
		// Buddy-call invitation email.
		buddyCallInvitedAt: integer('buddy_call_invited_at', { mode: 'timestamp' }),
		buddyCallInvitedBy: text('buddy_call_invited_by').references(() => user.id, {
			onDelete: 'set null'
		}),
		// Buddy call that actually happened (date + with whom).
		buddyCallAt: integer('buddy_call_at', { mode: 'timestamp' }),
		buddyCallWith: text('buddy_call_with'),
		// Buddy call deliberately skipped ("not needed" — e.g. founder, or a member
		// already in regular contact). Counts as satisfying the buddy-call step.
		buddyCallSkippedAt: integer('buddy_call_skipped_at', { mode: 'timestamp' }),
		buddyCallSkippedBy: text('buddy_call_skipped_by').references(() => user.id, {
			onDelete: 'set null'
		}),
		// Set aside as unresponsive ("No response" lane). Non-destructive parking for
		// members who never engaged and likely never will. Reversible.
		dormantAt: integer('dormant_at', { mode: 'timestamp' }),
		dormantBy: text('dormant_by').references(() => user.id, { onDelete: 'set null' }),
		// On standby ("Standby" lane). Engaged member who asked to pause and will
		// return. `standbyUntil` is an optional follow-up date — once it passes the
		// card flags for attention so they aren't forgotten. Mutually exclusive with
		// dormant. Reversible.
		standbyAt: integer('standby_at', { mode: 'timestamp' }),
		standbyBy: text('standby_by').references(() => user.id, { onDelete: 'set null' }),
		standbyUntil: integer('standby_until', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		// Idempotency: at most one onboarding row per application (SQLite allows
		// multiple NULLs, so manually-created rows without an application are fine).
		uniqueApplication: uniqueIndex('member_onboarding_application_unique').on(table.applicationId)
	})
);

// Dated, attributed notes attached to an onboarding journey.
export const memberOnboardingNotes = sqliteTable('member_onboarding_notes', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	onboardingId: text('onboarding_id')
		.notNull()
		.references(() => memberOnboarding.id, { onDelete: 'cascade' }),
	text: text('text').notNull(),
	createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// Timeline of things that happened during an onboarding journey. Appended
// automatically by the relevant actions. `actorUserId` is null for system events.
export const memberOnboardingEvents = sqliteTable('member_onboarding_events', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	onboardingId: text('onboarding_id')
		.notNull()
		.references(() => memberOnboarding.id, { onDelete: 'cascade' }),
	// accepted | reminder_sent | logged_in | buddy_call_invited | buddy_call_held |
	// note_added | note_edited | note_deleted | completed
	type: text('type').notNull(),
	detail: text('detail'),
	actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

// One member asking another for their contact details (drizzle/0006).
//
// Open requests older than 30 days are marked 'expired' lazily, at the start of
// every request operation (see $lib/server/contact-requests.ts), so the unique
// index below never blocks a new request after an old one lapsed.
export const contactRequests = sqliteTable(
	'contact_requests',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		requesterId: text('requester_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		receiverId: text('receiver_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		note: text('note').notNull(),
		// 'open' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | 'revoked'
		status: text('status').notNull().default('open'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		answeredAt: integer('answered_at', { mode: 'timestamp' })
	},
	(table) => ({
		receiverStatus: index('contact_requests_receiver_status').on(table.receiverId, table.status),
		requesterCreated: index('contact_requests_requester_created').on(
			table.requesterId,
			table.createdAt
		),
		openUnique: uniqueIndex('contact_requests_open_unique')
			.on(table.requesterId, table.receiverId)
			.where(sql`status = 'open'`)
	})
);

// ─── Task board (drizzle/0008) ──────────────────────────────────────────────
//
// The rules live in $lib/tasks/* (pure) and $lib/server/tasks/* (IO). Every
// state change is a conditional UPDATE … WHERE state IN (…), so two people
// acting on one task at once cannot both win.

// The unions live with the rules; re-exported here for server code that reads
// the schema.
export {
	TASK_STATES,
	TASK_AUDIENCES,
	TASK_REVIEW_DECISIONS,
	type TaskState,
	type TaskAudience,
	type TaskReviewDecision
} from '../../tasks/types';

/** The title and finishing bonus that tie the steps of one task together. */
export const taskGroups = sqliteTable('task_groups', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	title: text('title').notNull(),
	/** 10% of the steps' base ECO, fixed at creation. */
	bonusEco: integer('bonus_eco').notNull().default(0),
	createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	archivedAt: integer('archived_at', { mode: 'timestamp' }),
	legacyPuckstackId: text('legacy_puckstack_id').unique()
});

export const tasks = sqliteTable(
	'tasks',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		groupId: text('group_id').references(() => taskGroups.id, { onDelete: 'cascade' }),
		/** 0-based position within the group; null for a single task. */
		stepIndex: integer('step_index'),
		title: text('title').notNull(),
		descriptionMd: text('description_md').notNull(),
		/** "Done when". */
		deliverable: text('deliverable').notNull(),
		/** A TaskSize from $lib/tasks/sizes. */
		size: text('size').notNull(),
		/** The size's base ECO, copied at creation. */
		rewardEco: integer('reward_eco').notNull(),
		whoCanTake: text('who_can_take', { enum: TASK_AUDIENCES }).notNull().default('everyone'),
		state: text('state', { enum: TASK_STATES }).notNull().default('open'),
		creatorId: text('creator_id').references(() => user.id, { onDelete: 'set null' }),
		assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
		takenAt: integer('taken_at', { mode: 'timestamp' }),
		dueAt: integer('due_at', { mode: 'timestamp' }),
		bonusEarned: integer('bonus_earned', { mode: 'boolean' }).notNull().default(false),
		wentOverdue: integer('went_overdue', { mode: 'boolean' }).notNull().default(false),
		legacyCreatorName: text('legacy_creator_name'),
		legacyAssigneeName: text('legacy_assignee_name'),
		reviewsRequired: integer('reviews_required').notNull().default(1),
		takeoverRequestedBy: text('takeover_requested_by').references(() => user.id, {
			onDelete: 'set null'
		}),
		takeoverRequestedAt: integer('takeover_requested_at', { mode: 'timestamp' }),
		/** The current assignee's first proof; reset whenever the assignee changes. */
		submittedAt: integer('submitted_at', { mode: 'timestamp' }),
		completedAt: integer('completed_at', { mode: 'timestamp' }),
		archivedAt: integer('archived_at', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		legacyPuckstackId: text('legacy_puckstack_id').unique()
	},
	(table) => ({
		state: index('tasks_state').on(table.state),
		assigneeState: index('tasks_assignee_state').on(table.assigneeId, table.state),
		groupStep: index('tasks_group_step').on(table.groupId, table.stepIndex)
	})
);

export const taskDependencies = sqliteTable(
	'task_dependencies',
	{
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		dependsOnTaskId: text('depends_on_task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' })
	},
	(table) => ({
		pk: primaryKey({ columns: [table.taskId, table.dependsOnTaskId] })
	})
);

export const taskProofs = sqliteTable(
	'task_proofs',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		submittedBy: text('submitted_by').references(() => user.id, { onDelete: 'set null' }),
		bodyMd: text('body_md').notNull(),
		/** JSON string[]: http(s) URLs. */
		links: text('links').notNull().default('[]'),
		/** JSON string[]: file names under tasks/<task_id>/ in storage. */
		images: text('images').notNull().default('[]'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		taskCreated: index('task_proofs_task_created').on(table.taskId, table.createdAt)
	})
);

export const taskReviews = sqliteTable(
	'task_reviews',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		proofId: text('proof_id')
			.notNull()
			.references(() => taskProofs.id, { onDelete: 'cascade' }),
		reviewerId: text('reviewer_id').references(() => user.id, { onDelete: 'set null' }),
		decision: text('decision', { enum: TASK_REVIEW_DECISIONS }).notNull(),
		note: text('note'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		proofReviewer: uniqueIndex('task_reviews_proof_reviewer').on(table.proofId, table.reviewerId)
	})
);

/**
 * History on the task page. Payouts and penalties name their event row as the
 * ledger source, so one event can pay at most once.
 */
export const taskEvents = sqliteTable(
	'task_events',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		action: text('action').notNull(),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		/** JSON object, action-specific. */
		metadata: text('metadata'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		taskCreated: index('task_events_task_created').on(table.taskId, table.createdAt)
	})
);

export const taskComments = sqliteTable(
	'task_comments',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
		bodyMd: text('body_md').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		taskCreated: index('task_comments_task_created').on(table.taskId, table.createdAt)
	})
);

// ECO a member put on a task, held here until it is approved (paid to the
// person who did it) or cancelled (returned). See $lib/server/tasks/boosts.ts.
export const taskBoosts = sqliteTable(
	'task_boosts',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
		eco: integer('eco').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		paidAt: integer('paid_at', { mode: 'timestamp' }),
		refundedAt: integer('refunded_at', { mode: 'timestamp' })
	},
	(table) => ({
		task: index('task_boosts_task').on(table.taskId)
	})
);

// A public thank-you from one member to another. See $lib/server/thanks.ts.
export const thanks = sqliteTable(
	'thanks',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		fromUserId: text('from_user_id').references(() => user.id, { onDelete: 'set null' }),
		toUserId: text('to_user_id').references(() => user.id, { onDelete: 'set null' }),
		/** 0 is fine: the note matters more than the amount. */
		eco: integer('eco').notNull().default(0),
		note: text('note').notNull(),
		/** The done task it is for, when it was sent from one. */
		taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
		/** The steward who hid it. The ECO stays where it went. */
		hiddenBy: text('hidden_by').references(() => user.id, { onDelete: 'set null' }),
		hiddenAt: integer('hidden_at', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => ({
		created: index('thanks_created').on(table.createdAt),
		toCreated: index('thanks_to_created').on(table.toUserId, table.createdAt),
		fromCreated: index('thanks_from_created').on(table.fromUserId, table.createdAt),
		task: index('thanks_task').on(table.taskId)
	})
);

export type Task = typeof tasks.$inferSelect;
export type TaskGroup = typeof taskGroups.$inferSelect;
export type TaskProof = typeof taskProofs.$inferSelect;
export type TaskBoost = typeof taskBoosts.$inferSelect;
export type Thanks = typeof thanks.$inferSelect;
export type TaskReview = typeof taskReviews.$inferSelect;
export type TaskEvent = typeof taskEvents.$inferSelect;
export type TaskComment = typeof taskComments.$inferSelect;
