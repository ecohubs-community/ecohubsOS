/**
 * One-time import of EcoHubs' Puckstack tasks into the task board.
 *
 * Run by `scripts/import-puckstack.ts` on cutover night, after
 * `drizzle/0008_tasks.sql` and the Offcoin import, before the ledger and task
 * board PRs merge. Plain Node (type stripping) on raw better-sqlite3, so only
 * relative `.ts` imports here.
 *
 * It moves the work, never the money: every ECO and XP Puckstack tasks paid
 * arrives through the Offcoin import, so nothing here touches
 * `ledger_entries`, `user.eco` or `user.xp`, and verification fails if
 * anything did.
 *
 * Order (storage is async, better-sqlite3 transactions are sync):
 *  1. read Puckstack and build the whole plan (no writes);
 *  2. read and check every proof image (no writes);
 *  3. unless dry run or a problem: store the images, confirm each;
 *  4. one transaction: insert everything ON CONFLICT DO NOTHING, verify,
 *     commit, or roll back on dry run or a problem.
 *
 * Every row keeps its Puckstack id (tasks, groups, comments, events, proofs),
 * so a second run inserts nothing and never overwrites later edits.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { Database } from 'better-sqlite3';
import { createResolver, type TargetUser } from './identity.ts';
import { TOKEN_TX } from './offcoin.ts';
import {
	assembleDescription,
	plainToMarkdown,
	toMarkdown,
	toPlainText
} from './puckstack-markdown.ts';
import { checkImage } from '../image-check.ts';
import { PROOF_IMAGE_POLICY, TASK_ID, proofImageKey } from '../tasks/images.ts';
import type { Storage } from '../s3-storage.ts';
import type { TaskAudience, TaskState } from '../../tasks/types.ts';
import type { TaskSize } from '../../tasks/sizes.ts';

// ---------------------------------------------------------------------------
// Options and report
// ---------------------------------------------------------------------------

/** Where proof images are read from: Puckstack's bucket, or a local mirror of it. */
export interface ImageSource {
	/** The object's bytes, or `null` when nothing is stored under `key`. */
	get(key: string): Promise<Uint8Array | null>;
}

export type ImageTarget = Pick<Storage, 'exists' | 'put'>;

export interface PuckstackImportOptions {
	puckstack: Database;
	target: Database;
	/** Puckstack workspace slug; EcoHubs is `ecohubs`. */
	workspaceSlug: string;
	/** `null` imports proofs without their images (`--no-images`). */
	images: { source: ImageSource; target: ImageTarget } | null;
	dryRun: boolean;
	/** `POLICY.tasks.daysToFinish`, passed in so the board and the import agree. */
	daysToFinish: number;
	/** Unix seconds for the rows the importer writes itself. */
	now?: number;
}

export type RowStatus = 'inserted' | 'present';

export interface PersonLine {
	puckstackId: string;
	name: string;
	userId: string | null;
	/** How they matched, or why not. Never an email. */
	how: string;
	roles: string[];
}

export interface ImageLine {
	/** The bucket key, or with --no-images the URL as written when it names none. */
	sourceKey: string;
	name: string | null;
	status: 'copied' | 'would copy' | 'present' | 'left behind' | 'failed';
}

export interface ProofLine {
	id: string;
	links: number;
	images: ImageLine[];
	status: RowStatus;
}

export interface TaskLine {
	puckstackId: string;
	id: string;
	title: string;
	group: string | null;
	stepIndex: number | null;
	from: string;
	to: TaskState;
	size: TaskSize;
	rewardEco: number;
	/** What Offcoin paid the assignee for it; null when the ledger has no such row. */
	paidEco: number | null;
	creator: string;
	assignee: string | null;
	status: RowStatus;
	comments: { id: string; author: string; status: RowStatus }[];
	events: { id: string; from: string; to: string; status: RowStatus }[];
	proofs: ProofLine[];
	dependsOn: string[];
}

export interface GroupLine {
	puckstackId: string;
	id: string;
	title: string;
	steps: number;
	bonusEco: number;
	status: RowStatus;
}

export interface PuckstackReport {
	dryRun: boolean;
	rolledBack: boolean;
	workspace: { slug: string; id: string };
	withImages: boolean;
	people: PersonLine[];
	groups: GroupLine[];
	tasks: TaskLine[];
	rows: Record<
		'groups' | 'tasks' | 'dependencies' | 'proofs' | 'events' | 'comments',
		{
			inserted: number;
			present: number;
		}
	>;
	/** `wouldCopy`: checked and not yet stored, in a dry run or a rolled-back run. */
	images: { copied: number; wouldCopy: number; present: number; leftBehind: number };
	counts: { source: Record<string, number>; target: Record<string, number> };
	/** Held tasks and anything else a person should look at after the run. */
	checkByHand: string[];
	warnings: string[];
	/** Anything here rolls the run back; the CLI exits 1. */
	problems: string[];
}

// ---------------------------------------------------------------------------
// Pure mapping rules (exported for the specs)
// ---------------------------------------------------------------------------

/** Puckstack's own thresholds (`getDifficultyForReward`); Epic becomes Hard. */
export function sizeForReward(eco: number): TaskSize {
	if (eco <= 50) return 'trivial';
	if (eco <= 150) return 'easy';
	if (eco <= 350) return 'medium';
	return 'hard';
}

export function audienceForLevel(level: number | null): TaskAudience {
	if (level === null || level <= 0) return 'everyone';
	if (level === 1) return 'some_experience';
	return 'experienced';
}

const STATE_MAP: Record<string, TaskState> = {
	draft: 'open',
	open: 'open',
	taken: 'taken',
	overdue: 'overdue',
	proof_submitted: 'in_review',
	disputed: 'in_review',
	rejected: 'changes_requested',
	approved: 'done',
	archived: 'archived',
	cancelled: 'cancelled'
};

export function mapState(state: string): TaskState | null {
	return STATE_MAP[state] ?? null;
}

/** Puckstack history action → the board's event action (null: keep as `puckstack_<action>`). */
const ACTION_MAP: Record<string, string> = {
	created: 'created',
	task_created: 'created',
	taken: 'taken',
	proof_submitted: 'submitted',
	approved: 'approved',
	vote_approve: 'review_approved',
	rejected: 'changes_requested',
	takeover_requested: 'takeover_requested',
	takeover_declined: 'kept',
	takeover_completed: 'taken_over',
	handed_over: 'handed_over',
	deadline_missed: 'went_overdue',
	auto_released: 'auto_released',
	released: 'released',
	abandoned: 'given_back',
	cancelled: 'cancelled',
	resumed: 'reopened',
	archived: 'archived',
	edited: 'edited'
};

export function mapAction(action: string): string {
	return ACTION_MAP[action] ?? `puckstack_${action}`;
}

/**
 * Puckstack wrote `JSON.stringify(...)` into a drizzle JSON column, so most
 * rows are a JSON string holding JSON. Decode until it is an object.
 */
export function parseMetadata(raw: unknown): Record<string, unknown> {
	let value: unknown = raw;
	for (let i = 0; i < 3 && typeof value === 'string'; i++) {
		try {
			value = JSON.parse(value);
		} catch {
			return {};
		}
	}
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

/** The bucket key of a Puckstack proof image URL: everything from `proof/` on. */
export function proofSourceKey(url: string): string | null {
	let at = 0;
	if (!url.startsWith('proof/')) {
		const found = url.indexOf('/proof/');
		if (found < 0) return null;
		at = found + 1;
	}
	const key = url.slice(at).split(/[?#]/)[0];
	if (!/^proof\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(key)) return null;
	if (key.split('/').some((part) => part === '.' || part === '..')) return null;
	return key;
}

/** The stored name: stable per source key, so a rerun finds what it copied. */
export function targetImageName(sourceKey: string, extension: string): string {
	return `${createHash('sha256').update(sourceKey).digest('hex').slice(0, 32)}.${extension}`;
}

/**
 * A quest's steps in an order where every step comes after the steps it
 * waits for (the board's "starts after" only points back). Among steps that
 * are ready, Puckstack's `sequence` first — empty on quests made before the
 * column existed — then creation time, then insertion order.
 */
export function orderSteps<
	T extends { id: string; sequence: number | null; created_at: number; rowid: number }
>(
	steps: readonly T[],
	dependsOn: ReadonlyMap<string, readonly string[]>
): { steps: T[]; cyclic: boolean } {
	const byKey = (a: T, b: T) =>
		(a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER) ||
		a.created_at - b.created_at ||
		a.rowid - b.rowid;
	const ids = new Set(steps.map((s) => s.id));
	const left = [...steps].sort(byKey);
	const placed = new Set<string>();
	const out: T[] = [];
	while (left.length > 0) {
		const i = left.findIndex((s) =>
			(dependsOn.get(s.id) ?? []).every((dep) => !ids.has(dep) || placed.has(dep))
		);
		if (i < 0) return { steps: [...out, ...left], cyclic: true };
		const [next] = left.splice(i, 1);
		out.push(next);
		placed.add(next.id);
	}
	return { steps: out, cyclic: false };
}

function isHttpLink(value: unknown): value is string {
	if (typeof value !== 'string' || value.length > 500) return false;
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------------------
// Image sources
// ---------------------------------------------------------------------------

async function readAll(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	const reader = body.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
	}
	const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
	let at = 0;
	for (const c of chunks) {
		out.set(c, at);
		at += c.byteLength;
	}
	return out;
}

/** Puckstack's bucket through the S3 API (or the in-memory stand-in in specs). */
export function storageImageSource(storage: Pick<Storage, 'get'>): ImageSource {
	return {
		async get(key) {
			const object = await storage.get(key);
			return object ? readAll(object.body) : null;
		}
	};
}

/** A folder holding the bucket's objects at their keys (e.g. from `mc mirror`). */
export function dirImageSource(dir: string): ImageSource {
	const root = resolve(dir);
	return {
		async get(key) {
			const path = resolve(root, key);
			if (!path.startsWith(root + sep)) return null;
			try {
				return new Uint8Array(await readFile(path));
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
				throw err;
			}
		}
	};
}

// ---------------------------------------------------------------------------
// Puckstack rows
// ---------------------------------------------------------------------------

interface PsUser {
	id: string;
	name: string;
	email: string | null;
}

interface PsTask {
	rowid: number;
	id: string;
	creator_id: string;
	assignee_id: string | null;
	quest_id: string | null;
	state: string;
	sequence: number | null;
	reward_eco: number;
	/** What Puckstack would pay now: the base times the multiplier, until the bonus phase ends. */
	reward_eco_current: number | null;
	level_required: number | null;
	takeover_requested_by: string | null;
	takeover_requested_at: number | null;
	created_at: number;
	updated_at: number;
	archived_at: number | null;
	title: string | null;
	summary: string | null;
	description_md: string | null;
	deliverable: string | null;
}

interface PsDeadline {
	task_id: string;
	deadline_at: number;
	created_at: number;
}

interface PsHistory {
	id: string;
	task_id: string;
	action: string;
	actor_id: string | null;
	metadata: unknown;
	created_at: number;
}

interface PsComment {
	id: string;
	parent_id: string;
	user_id: string;
	comment: string;
	created_at: number;
}

interface PsDispute {
	id: string;
	task_id: string;
	raised_by: string;
	reason: string;
	created_at: number;
	resolved_at: number | null;
}

interface PsQuest {
	id: string;
	title: string;
	description: string | null;
	reward_bonus_eco: number;
	created_at: number;
}

interface PsDependency {
	quest_id: string;
	task_id: string;
	depends_on_task_id: string;
}

function columns(db: Database, table: string): Set<string> {
	return new Set(
		(db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
	);
}

function hasTable(db: Database, table: string): boolean {
	return (
		db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
		undefined
	);
}

function readPuckstack(db: Database, workspaceId: string) {
	const taskCols = columns(db, 'tasks');
	// Production has the takeover columns (Puckstack migration 0010); older
	// copies used for rehearsals may not.
	const opt = (name: string) => (taskCols.has(name) ? `t.${name}` : `NULL AS ${name}`);

	const users = db.prepare('SELECT id, name, email FROM users').all() as PsUser[];
	const tasks = db
		.prepare(
			`SELECT t.rowid AS rowid, t.id, t.creator_id, t.assignee_id, t.quest_id, t.state, ${opt('sequence')},
			        t.reward_eco, ${opt('reward_eco_current')}, t.level_required, ${opt('takeover_requested_by')},
			        ${opt('takeover_requested_at')}, t.created_at, t.updated_at, t.archived_at,
			        d.title, d.summary, d.description_md, d.deliverable
			 FROM tasks t LEFT JOIN task_details d ON d.task_id = t.id
			 WHERE t.workspace_id = ? ORDER BY t.created_at, t.rowid`
		)
		.all(workspaceId) as PsTask[];
	const inWs = 'SELECT id FROM tasks WHERE workspace_id = ?';
	const deadlines = db
		.prepare(
			`SELECT task_id, deadline_at, created_at FROM task_deadlines
			 WHERE task_id IN (${inWs}) ORDER BY created_at, deadline_at`
		)
		.all(workspaceId) as PsDeadline[];
	const history = db
		.prepare(
			`SELECT id, task_id, action, actor_id, metadata, created_at FROM task_history
			 WHERE task_id IN (${inWs}) ORDER BY created_at, rowid`
		)
		.all(workspaceId) as PsHistory[];
	const comments = db
		.prepare(
			`SELECT id, task_id AS parent_id, user_id, comment, created_at FROM task_comments
			 WHERE task_id IN (${inWs}) ORDER BY created_at, rowid`
		)
		.all(workspaceId) as PsComment[];
	const disputes = db
		.prepare(
			`SELECT id, task_id, raised_by, reason, created_at, resolved_at FROM task_disputes
			 WHERE task_id IN (${inWs}) ORDER BY created_at, rowid`
		)
		.all(workspaceId) as PsDispute[];
	const quests = db
		.prepare(
			`SELECT id, title, description, reward_bonus_eco, created_at FROM quests
			 WHERE workspace_id = ? ORDER BY created_at, id`
		)
		.all(workspaceId) as PsQuest[];
	const inQuests = 'SELECT id FROM quests WHERE workspace_id = ?';
	const dependencies = db
		.prepare(
			`SELECT quest_id, task_id, depends_on_task_id FROM quest_dependencies
			 WHERE quest_id IN (${inQuests}) ORDER BY rowid`
		)
		.all(workspaceId) as PsDependency[];
	// Older copies used for rehearsals predate quest comments.
	const questComments = !hasTable(db, 'quest_comments')
		? []
		: (db
				.prepare(
					`SELECT id, quest_id AS parent_id, user_id, comment, created_at FROM quest_comments
			 WHERE quest_id IN (${inQuests}) ORDER BY created_at, rowid`
				)
				.all(workspaceId) as PsComment[]);
	return {
		users,
		tasks,
		deadlines,
		history,
		comments,
		disputes,
		quests,
		dependencies,
		questComments
	};
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
	const out = new Map<string, T[]>();
	for (const row of rows) {
		const k = key(row);
		const list = out.get(k);
		if (list) list.push(row);
		else out.set(k, [row]);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

interface TaskRow {
	id: string;
	group_id: string | null;
	step_index: number | null;
	title: string;
	description_md: string;
	deliverable: string;
	size: TaskSize;
	reward_eco: number;
	who_can_take: TaskAudience;
	state: TaskState;
	creator_id: string | null;
	assignee_id: string | null;
	taken_at: number | null;
	due_at: number | null;
	bonus_earned: number;
	went_overdue: number;
	legacy_creator_name: string | null;
	legacy_assignee_name: string | null;
	takeover_requested_by: string | null;
	takeover_requested_at: number | null;
	submitted_at: number | null;
	completed_at: number | null;
	archived_at: number | null;
	created_at: number;
	updated_at: number;
	legacy_puckstack_id: string;
}

interface GroupRow {
	id: string;
	title: string;
	bonus_eco: number;
	created_by: string | null;
	created_at: number;
	legacy_puckstack_id: string;
}

interface CommentRow {
	id: string;
	user_id: string | null;
	author: string;
	body_md: string;
	created_at: number;
}

interface EventRow {
	id: string;
	source: string;
	action: string;
	actor_id: string | null;
	metadata: string;
	created_at: number;
}

interface PlannedImage {
	sourceKey: string;
	name: string | null;
	bytes: Uint8Array | null;
	contentType: string | null;
	status: ImageLine['status'];
}

interface ProofRow {
	id: string;
	submitted_by: string | null;
	body_md: string;
	links: string[];
	images: PlannedImage[];
	created_at: number;
}

interface PlannedTask {
	source: PsTask;
	row: TaskRow;
	comments: CommentRow[];
	events: EventRow[];
	proofs: ProofRow[];
	dependsOn: string[];
	paidEco: number | null;
	creator: string;
	assignee: string | null;
}

const TAKE_ACTIONS = new Set(['taken', 'takeover_completed', 'handed_over']);
/** An approval vote, or an admin resolving a dispute in the assignee's favour. */
const isApproval = (h: PsHistory) =>
	h.action === 'approved' ||
	(h.action === 'dispute_resolved' && parseMetadata(h.metadata).outcome === 'approve_task');
const HELD: TaskState[] = ['taken', 'overdue', 'in_review', 'changes_requested'];
const NEEDS_ASSIGNEE: TaskState[] = ['taken', 'overdue', 'changes_requested'];
const DAY = 86_400;

/**
 * The board's field limits (`LIMITS` in `$lib/tasks/validation`, which plain
 * Node cannot load; a spec keeps the two equal). An imported field outside
 * them is kept, but the board's edit form refuses it until someone fixes it.
 */
export const BOARD_LIMITS = {
	title: { min: 4, max: 100 },
	description: { min: 20, max: 5000 },
	deliverable: { min: 5, max: 1000 }
} as const;

export async function importPuckstack(opts: PuckstackImportOptions): Promise<PuckstackReport> {
	const { puckstack, target, workspaceSlug, images, dryRun, daysToFinish } = opts;
	const now = opts.now ?? Math.floor(Date.now() / 1000);
	const problems: string[] = [];
	const warnings: string[] = [];
	const checkByHand: string[] = [];

	// --- 1. Read ---------------------------------------------------------------
	const workspace = puckstack
		.prepare('SELECT id, slug FROM workspaces WHERE slug = ?')
		.get(workspaceSlug) as { id: string; slug: string } | undefined;
	if (!workspace) throw new Error(`No Puckstack workspace with slug "${workspaceSlug}"`);

	const ps = readPuckstack(puckstack, workspace.id);
	const psUsers = new Map(ps.users.map((u) => [u.id, u]));
	const deadlinesByTask = groupBy(ps.deadlines, (d) => d.task_id);
	const historyByTask = groupBy(ps.history, (h) => h.task_id);
	const commentsByTask = groupBy(ps.comments, (c) => c.parent_id);
	const commentsByQuest = groupBy(ps.questComments, (c) => c.parent_id);
	const disputesByTask = groupBy(ps.disputes, (d) => d.task_id);
	const quests = new Map(ps.quests.map((q) => [q.id, q]));

	// --- 2. People -------------------------------------------------------------
	const targetUsers = (
		target.prepare('SELECT id, email, puckstack_user_id FROM user').all() as {
			id: string;
			email: string;
			puckstack_user_id: string | null;
		}[]
	).map((u): TargetUser => ({ id: u.id, email: u.email, puckstackUserId: u.puckstack_user_id }));
	const resolver = createResolver({
		users: targetUsers,
		workspaceId: workspace.id,
		puckstackEmails: new Map(ps.users.filter((u) => u.email).map((u) => [u.id, u.email as string]))
	});
	const people = new Map<string, PersonLine>();

	function person(puckstackId: string | null | undefined, role: string) {
		if (!puckstackId) return null;
		let p = people.get(puckstackId);
		if (!p) {
			const resolution = resolver.resolvePuckstackUser(puckstackId);
			p = {
				puckstackId,
				name: toPlainText(psUsers.get(puckstackId)?.name) || 'Unknown Puckstack user',
				userId: resolution.userId,
				how:
					resolution.userId !== null
						? resolution.via === 'email'
							? 'matched by email'
							: 'matched by Puckstack id'
						: `unmatched: ${resolution.reason}`,
				roles: []
			};
			people.set(puckstackId, p);
		}
		if (!p.roles.includes(role)) p.roles.push(role);
		return p;
	}
	const userIdOf = (puckstackId: unknown, role: string) =>
		typeof puckstackId === 'string' ? (person(puckstackId, role)?.userId ?? null) : null;
	const label = (p: ReturnType<typeof person>) =>
		p ? `${p.name} (${p.userId ? p.how : 'unmatched'})` : 'nobody';

	// --- 3. Groups and steps -----------------------------------------------------
	const stepsByQuest = new Map<string, PsTask[]>();
	for (const t of ps.tasks) {
		if (!t.quest_id) continue;
		if (!quests.has(t.quest_id)) {
			warnings.push(
				`Task ${t.id} names quest ${t.quest_id}, which is not in this workspace; imported as a single task`
			);
			continue;
		}
		const steps = stepsByQuest.get(t.quest_id);
		if (steps) steps.push(t);
		else stepsByQuest.set(t.quest_id, [t]);
	}
	// Dependencies first: they decide the step order.
	const questOfTask = new Map<string, string>();
	for (const [questId, steps] of stepsByQuest)
		for (const t of steps) questOfTask.set(t.id, questId);
	const dependsOn = new Map<string, string[]>();
	for (const d of ps.dependencies) {
		const a = questOfTask.get(d.task_id);
		const b = questOfTask.get(d.depends_on_task_id);
		if (!a || a !== b || a !== d.quest_id || d.task_id === d.depends_on_task_id) {
			warnings.push(
				`Dependency ${d.task_id} → ${d.depends_on_task_id} is not between two steps of one quest; skipped`
			);
			continue;
		}
		const list = dependsOn.get(d.task_id) ?? [];
		if (!list.includes(d.depends_on_task_id)) list.push(d.depends_on_task_id);
		dependsOn.set(d.task_id, list);
	}

	const stepOf = new Map<string, { questId: string; index: number }>();
	const groups: GroupRow[] = [];
	for (const q of ps.quests) {
		const found = stepsByQuest.get(q.id) ?? [];
		if (found.length === 0) {
			warnings.push(`Quest ${q.id} "${toPlainText(q.title)}" has no steps; skipped`);
			continue;
		}
		const { steps, cyclic } = orderSteps(found, dependsOn);
		if (cyclic)
			warnings.push(`Quest ${q.id}: its dependencies form a loop; steps ordered by sequence`);
		steps.forEach((s, index) => stepOf.set(s.id, { questId: q.id, index }));
		// The board only lets a step start after earlier steps; drop any link that
		// would point forward (only possible with a loop).
		for (const s of steps) {
			const own = stepOf.get(s.id)!.index;
			const kept = (dependsOn.get(s.id) ?? []).filter(
				(dep) => (stepOf.get(dep)?.index ?? own) < own
			);
			if (kept.length !== (dependsOn.get(s.id) ?? []).length) {
				warnings.push(`Step ${s.id}: dropped a dependency on a later step`);
			}
			dependsOn.set(s.id, kept);
		}
		groups.push({
			id: q.id,
			title: toPlainText(q.title) || 'Untitled task',
			bonus_eco: q.reward_bonus_eco,
			created_by: userIdOf(steps[0].creator_id, 'quest creator'),
			created_at: q.created_at,
			legacy_puckstack_id: q.id
		});
	}

	// --- 4. Tasks ----------------------------------------------------------------
	const planned: PlannedTask[] = [];
	const selectPaid = target.prepare(
		`SELECT sum(eco) AS eco FROM ledger_entries
		 WHERE user_id = ? AND kind = 'import' AND source_type = ? AND reason = ?`
	);
	/** Offcoin names the task only in the reason of its ECO row. */
	const paidFor = (userId: string, taskId: string) =>
		(selectPaid.get(userId, TOKEN_TX, `Task completed: ${taskId}`) as { eco: number | null }).eco;
	for (const t of ps.tasks) {
		if (!TASK_ID.test(t.id)) {
			problems.push(`Task ${t.id}: id does not fit the board's task id rule`);
			continue;
		}
		const state = mapState(t.state);
		if (!state) {
			problems.push(`Task ${t.id}: unknown Puckstack state "${t.state}"`);
			continue;
		}
		const history = historyByTask.get(t.id) ?? [];
		const title = toPlainText(t.title) || 'Untitled task';

		const latestTake = [...history].reverse().find((h) => TAKE_ACTIONS.has(h.action)) ?? null;
		const sinceTake = (h: PsHistory) => !latestTake || h.created_at >= latestTake.created_at;
		const proofsHistory = history.filter((h) => h.action === 'proof_submitted');
		const firstProofSinceTake = proofsHistory.find(sinceTake) ?? null;
		const lastProof = proofsHistory.at(-1) ?? null;
		const deadline = (deadlinesByTask.get(t.id) ?? []).at(-1) ?? null;
		const held = HELD.includes(state);
		const finished = state === 'done';

		const wentOverdue =
			state === 'overdue' ||
			((held || finished) && history.some((h) => h.action === 'deadline_missed' && sinceTake(h)));
		// Puckstack keeps the multiplier in `reward_eco_current` while the bonus
		// phase lasts (until a deadline with a multiplier above 1, or 3 days after
		// a take without a deadline) and pays that amount on approval. Its
		// scheduler only drops it from taken tasks, so once proof is in, what is
		// left there is the bonus the holder earned.
		const bonusEarned =
			(state === 'in_review' || state === 'changes_requested' || finished) &&
			firstProofSinceTake !== null &&
			t.reward_eco_current !== null &&
			t.reward_eco_current > t.reward_eco &&
			!wentOverdue;

		const keepsAssignee = state !== 'open';
		const assigneePerson = keepsAssignee ? person(t.assignee_id, 'assignee') : null;
		const creatorPerson = person(t.creator_id, 'creator');

		let takenAt: number | null = null;
		if (keepsAssignee && t.assignee_id)
			takenAt = latestTake?.created_at ?? (held ? t.updated_at : null);

		// Puckstack's scheduler never holds a taken task to a deadline set before
		// its latest take (a quest's deadlines date from the quest's creation),
		// and a task without a deadline never goes overdue there. Either way the
		// holder gets the board's days to finish from the import, as for changes
		// requested, instead of a date the board would find already passed.
		const ownDeadline =
			deadline && (!latestTake || deadline.deadline_at > latestTake.created_at) ? deadline : null;
		let dueAt: number | null = null;
		if (state === 'changes_requested') {
			dueAt = now + daysToFinish * DAY;
		} else if (state === 'taken' && !ownDeadline) {
			dueAt = now + daysToFinish * DAY;
			const why = deadline
				? `after its deadline of ${new Date(deadline.deadline_at * 1000).toISOString()} had passed (Puckstack ignores that deadline)`
				: 'without a deadline row';
			warnings.push(
				`Task ${t.id} "${title}": taken ${why}; due ${daysToFinish} days from the import`
			);
		} else if (held || finished) {
			dueAt = deadline?.deadline_at ?? null;
			if (dueAt === null && state === 'overdue') {
				dueAt = (takenAt ?? t.updated_at) + daysToFinish * DAY;
				warnings.push(
					`Task ${t.id} "${title}": overdue without a deadline row; due ${daysToFinish} days after it was taken`
				);
			}
		}

		if (NEEDS_ASSIGNEE.includes(state) && !assigneePerson?.userId) {
			problems.push(
				`Task ${t.id} "${title}": ${state} but its assignee (${label(assigneePerson)}) has no ecohubsOS account; match them by hand first`
			);
		}

		const step = stepOf.get(t.id) ?? null;
		const quest = step ? quests.get(step.questId) : undefined;
		const descriptionMd = assembleDescription({
			questDescription: step?.index === 0 ? toMarkdown(quest?.description) : '',
			summary: plainToMarkdown(t.summary),
			description: toMarkdown(t.description_md)
		});
		const deliverableMd = toMarkdown(t.deliverable);
		const outside = (
			[
				['title', title],
				['description', descriptionMd],
				['deliverable', deliverableMd]
			] as const
		).flatMap(([field, value]) => {
			const { min, max } = BOARD_LIMITS[field];
			return value.length < min || value.length > max
				? [`${field} is ${value.length} characters (${min}–${max})`]
				: [];
		});
		if (outside.length > 0) {
			warnings.push(
				`Task ${t.id} "${title}": ${outside.join(', ')}; the board's edit form refuses it until fixed`
			);
		}
		if (t.level_required !== null && t.level_required > 0) {
			warnings.push(
				`Task ${t.id} "${title}": Puckstack level ${t.level_required} became "${audienceForLevel(t.level_required)}"`
			);
		}

		const takeoverBy =
			state === 'taken' || state === 'overdue'
				? userIdOf(t.takeover_requested_by, 'takeover requester')
				: null;

		const row: TaskRow = {
			id: t.id,
			group_id: step ? step.questId : null,
			step_index: step ? step.index : null,
			title,
			description_md: descriptionMd,
			deliverable: deliverableMd,
			size: sizeForReward(t.reward_eco),
			reward_eco: t.reward_eco,
			who_can_take: audienceForLevel(t.level_required),
			state,
			creator_id: creatorPerson?.userId ?? null,
			assignee_id: assigneePerson?.userId ?? null,
			taken_at: takenAt,
			due_at: dueAt,
			bonus_earned: bonusEarned ? 1 : 0,
			went_overdue: wentOverdue ? 1 : 0,
			legacy_creator_name: creatorPerson && !creatorPerson.userId ? creatorPerson.name : null,
			legacy_assignee_name: assigneePerson && !assigneePerson.userId ? assigneePerson.name : null,
			takeover_requested_by: takeoverBy,
			takeover_requested_at: takeoverBy ? t.takeover_requested_at : null,
			submitted_at:
				state === 'in_review' || state === 'changes_requested' || finished
					? (lastProof?.created_at ?? (state === 'in_review' ? t.updated_at : null))
					: null,
			completed_at: finished
				? ([...history].reverse().find(isApproval)?.created_at ?? t.updated_at)
				: null,
			archived_at: state === 'archived' ? (t.archived_at ?? t.updated_at) : null,
			created_at: t.created_at,
			updated_at: t.updated_at,
			legacy_puckstack_id: t.id
		};

		if (held) {
			checkByHand.push(
				`Task ${t.id} "${title}": ${t.state} → ${state}, held by ${label(assigneePerson)}, due ${dueAt ? new Date(dueAt * 1000).toISOString() : 'never'}`
			);
		}
		if (state === 'in_review' && !lastProof) {
			warnings.push(`Task ${t.id} "${title}": in review but Puckstack has no proof in its history`);
		}

		// Comments: the task's, a quest's on step 1, an open dispute's reason.
		const commentRows: CommentRow[] = [];
		const addComment = (c: PsComment, prefix = '', plain = false) => {
			const author = person(c.user_id, 'comment author');
			commentRows.push({
				id: c.id,
				user_id: author?.userId ?? null,
				author: label(author),
				body_md: prefix + (plain ? plainToMarkdown(c.comment) : toMarkdown(c.comment)),
				created_at: c.created_at
			});
		};
		for (const c of commentsByTask.get(t.id) ?? []) addComment(c);
		if (step?.index === 0) for (const c of commentsByQuest.get(step.questId) ?? []) addComment(c);
		if (t.state === 'disputed') {
			const open = (disputesByTask.get(t.id) ?? []).filter((d) => d.resolved_at === null).at(-1);
			if (open) {
				addComment(
					{
						id: open.id,
						parent_id: t.id,
						user_id: open.raised_by,
						comment: open.reason,
						created_at: open.created_at
					},
					'Raised a dispute in Puckstack: ',
					true
				);
			} else {
				warnings.push(`Task ${t.id} "${title}": disputed, but no open dispute was found`);
			}
		}
		commentRows.sort((a, b) => a.created_at - b.created_at);

		// Puckstack's payout rules can't be repeated from the flags above, so the
		// approval keeps the payment the Offcoin import brought into the ledger.
		const paidEco = assigneePerson?.userId ? paidFor(assigneePerson.userId, t.id) : null;
		const lastApproval = history.filter((h) => mapAction(h.action) === 'approved').at(-1);

		// History and proofs.
		const eventRows: EventRow[] = [];
		const proofRows: ProofRow[] = [];
		for (const h of history) {
			const original = parseMetadata(h.metadata);
			const action = mapAction(h.action);
			const meta: Record<string, unknown> = {};
			if (action === 'taken_over' || action === 'handed_over') {
				meta.from = userIdOf(original.previousAssigneeId, 'previous assignee');
				meta.to = userIdOf(original.newAssigneeId, 'assignee');
			} else if (action === 'released' || action === 'auto_released') {
				meta.from = userIdOf(original.previousAssigneeId, 'previous assignee');
			} else if (action === 'given_back') {
				meta.late = Number(original.penalty) > 0;
			}
			if (h === lastApproval && paidEco !== null) meta.paidEco = paidEco;
			meta.puckstack = { action: h.action, metadata: original };
			eventRows.push({
				id: h.id,
				source: h.action,
				action,
				actor_id: userIdOf(h.actor_id, 'history actor'),
				metadata: JSON.stringify(meta),
				created_at: h.created_at
			});

			if (h.action === 'proof_submitted') {
				const submitter = person(h.actor_id, 'proof submitter');
				const urls = Array.isArray(original.images) ? original.images : [];
				const imgs: PlannedImage[] = [];
				for (const url of urls) {
					const key = typeof url === 'string' ? proofSourceKey(url) : null;
					if (!key) {
						const shown = String(url).slice(0, 200);
						const message = `Proof ${h.id} on task ${t.id}: image URL not understood (${shown})`;
						// With images that is a problem; with --no-images every image
						// stays behind, this one listed with the rest.
						if (images) {
							problems.push(message);
							continue;
						}
						warnings.push(`${message}; left behind`);
					}
					imgs.push({
						sourceKey: key ?? String(url).slice(0, 200),
						name: null,
						bytes: null,
						contentType: null,
						status: 'left behind'
					});
				}
				proofRows.push({
					id: h.id,
					submitted_by: submitter?.userId ?? null,
					body_md: plainToMarkdown(
						typeof original.description === 'string' ? original.description : ''
					),
					links: (Array.isArray(original.links) ? original.links : []).filter(isHttpLink),
					images: imgs,
					created_at: h.created_at
				});
			}
		}
		eventRows.push({
			id: `imported-${t.id}`,
			source: '(import)',
			action: 'imported',
			actor_id: null,
			metadata: JSON.stringify({ puckstackId: t.id, puckstackState: t.state }),
			created_at: now
		});

		planned.push({
			source: t,
			row,
			comments: commentRows,
			events: eventRows,
			proofs: proofRows,
			dependsOn: dependsOn.get(t.id) ?? [],
			paidEco,
			creator: label(creatorPerson),
			assignee: assigneePerson ? label(assigneePerson) : null
		});
	}

	// --- 5. Existing rows (second run, or a task imported under another id) ------
	const existingTaskIdByLegacy = new Map<string, string>();
	/** Planned ids an unrelated board task already uses: reported once, not verified again. */
	const collided = new Set<string>();
	const existingGroupIdByLegacy = new Map<string, string>();
	const legacyTaskStmt = target.prepare('SELECT id FROM tasks WHERE legacy_puckstack_id = ?');
	const idTaskStmt = target.prepare('SELECT legacy_puckstack_id AS legacy FROM tasks WHERE id = ?');
	for (const p of planned) {
		const byLegacy = legacyTaskStmt.get(p.row.id) as { id: string } | undefined;
		if (byLegacy) {
			existingTaskIdByLegacy.set(p.row.id, byLegacy.id);
			continue;
		}
		const byId = idTaskStmt.get(p.row.id) as { legacy: string | null } | undefined;
		if (byId) {
			collided.add(p.row.id);
			problems.push(
				`Task ${p.row.id}: an ecohubsOS task already has this id but is not this import`
			);
		}
	}
	const legacyGroupStmt = target.prepare(
		'SELECT id FROM task_groups WHERE legacy_puckstack_id = ?'
	);
	const idGroupStmt = target.prepare('SELECT 1 FROM task_groups WHERE id = ?');
	for (const g of groups) {
		const byLegacy = legacyGroupStmt.get(g.id) as { id: string } | undefined;
		if (byLegacy) existingGroupIdByLegacy.set(g.id, byLegacy.id);
		else if (idGroupStmt.get(g.id))
			problems.push(`Group ${g.id}: an ecohubsOS group already has this id but is not this import`);
	}
	const taskIdFor = (legacy: string) => existingTaskIdByLegacy.get(legacy) ?? legacy;
	const groupIdFor = (legacy: string) => existingGroupIdByLegacy.get(legacy) ?? legacy;

	// --- 6. Images: read and check everything, then store -----------------------
	let leftBehind = 0;
	for (const p of planned) {
		for (const proof of p.proofs) {
			for (const img of proof.images) {
				if (!images) {
					leftBehind++;
					continue;
				}
				const where = `Proof ${proof.id} on task ${p.row.id}, image ${img.sourceKey}`;
				let bytes: Uint8Array | null;
				try {
					bytes = await images.source.get(img.sourceKey);
				} catch (err) {
					img.status = 'failed';
					problems.push(`${where}: could not be read (${(err as Error).message})`);
					continue;
				}
				if (!bytes) {
					img.status = 'failed';
					problems.push(`${where}: not found in the image source`);
					continue;
				}
				const checked = checkImage(bytes, PROOF_IMAGE_POLICY);
				if (!checked.ok) {
					img.status = 'failed';
					problems.push(`${where}: refused by the upload checks (${checked.message})`);
					continue;
				}
				img.name = targetImageName(img.sourceKey, checked.extension);
				img.bytes = bytes;
				img.contentType = checked.contentType;
				img.status = 'would copy';
			}
		}
	}

	const rollback = dryRun || problems.length > 0;
	const stored = new Set<string>();
	const imageCounts = { copied: 0, wouldCopy: 0, present: 0, leftBehind };
	if (images) {
		for (const p of planned) {
			const taskId = taskIdFor(p.row.id);
			for (const proof of p.proofs) {
				for (const img of proof.images) {
					if (!img.name || !img.bytes || !img.contentType) continue;
					const key = proofImageKey(taskId, img.name);
					try {
						if (await images.target.exists(key)) {
							img.status = 'present';
							imageCounts.present++;
							stored.add(key);
							continue;
						}
						if (rollback) {
							imageCounts.wouldCopy++;
							continue;
						}
						await images.target.put(key, img.bytes, img.contentType);
						if (!(await images.target.exists(key))) {
							img.status = 'failed';
							problems.push(`Image ${key}: stored but not found afterwards`);
							continue;
						}
						img.status = 'copied';
						imageCounts.copied++;
						stored.add(key);
					} catch (err) {
						img.status = 'failed';
						problems.push(`Image ${key}: could not be stored (${(err as Error).message})`);
					}
				}
			}
		}
	}

	// --- 7. Write, verify, commit or roll back ----------------------------------
	const rows: PuckstackReport['rows'] = {
		groups: { inserted: 0, present: 0 },
		tasks: { inserted: 0, present: 0 },
		dependencies: { inserted: 0, present: 0 },
		proofs: { inserted: 0, present: 0 },
		events: { inserted: 0, present: 0 },
		comments: { inserted: 0, present: 0 }
	};
	const count = (table: keyof typeof rows, changes: number): RowStatus => {
		rows[table][changes > 0 ? 'inserted' : 'present']++;
		return changes > 0 ? 'inserted' : 'present';
	};

	const groupLines: GroupLine[] = [];
	const taskLines: TaskLine[] = [];

	class Rollback extends Error {}
	const money = () =>
		target
			.prepare(
				`SELECT (SELECT count(*) FROM ledger_entries) AS entries,
				        (SELECT coalesce(sum(eco), 0) FROM user) AS eco,
				        (SELECT coalesce(sum(xp), 0) FROM user) AS xp`
			)
			.get() as { entries: number; eco: number; xp: number };

	const insertGroup = target.prepare(
		`INSERT INTO task_groups (id, title, bonus_eco, created_by, created_at, archived_at, legacy_puckstack_id)
		 VALUES (@id, @title, @bonus_eco, @created_by, @created_at, NULL, @legacy_puckstack_id)
		 ON CONFLICT DO NOTHING`
	);
	const insertTask = target.prepare(
		`INSERT INTO tasks (id, group_id, step_index, title, description_md, deliverable, size, reward_eco,
		   who_can_take, state, creator_id, assignee_id, taken_at, due_at, bonus_earned, went_overdue,
		   legacy_creator_name, legacy_assignee_name, reviews_required, takeover_requested_by,
		   takeover_requested_at, submitted_at, completed_at, archived_at, created_at, updated_at,
		   legacy_puckstack_id)
		 VALUES (@id, @group_id, @step_index, @title, @description_md, @deliverable, @size, @reward_eco,
		   @who_can_take, @state, @creator_id, @assignee_id, @taken_at, @due_at, @bonus_earned, @went_overdue,
		   @legacy_creator_name, @legacy_assignee_name, 1, @takeover_requested_by,
		   @takeover_requested_at, @submitted_at, @completed_at, @archived_at, @created_at, @updated_at,
		   @legacy_puckstack_id)
		 ON CONFLICT DO NOTHING`
	);
	const insertDependency = target.prepare(
		'INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
	);
	const insertProof = target.prepare(
		`INSERT INTO task_proofs (id, task_id, submitted_by, body_md, links, images, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
	);
	const insertEvent = target.prepare(
		`INSERT INTO task_events (id, task_id, action, actor_id, metadata, created_at)
		 VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
	);
	const insertComment = target.prepare(
		`INSERT INTO task_comments (id, task_id, user_id, body_md, created_at)
		 VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
	);

	const targetCounts: Record<string, number> = {};
	try {
		// IMMEDIATE takes the write lock up front (waiting out busy_timeout), so
		// the app cannot write between the two money readings and fail the
		// check, and a read snapshot never has to be upgraded mid-transaction.
		target
			.transaction(() => {
				const before = money();

				for (const g of groups) {
					const status = existingGroupIdByLegacy.has(g.id)
						? count('groups', 0)
						: count('groups', insertGroup.run(g).changes);
					groupLines.push({
						puckstackId: g.id,
						id: groupIdFor(g.id),
						title: g.title,
						steps: planned.filter((p) => p.row.group_id === g.id).length,
						bonusEco: g.bonus_eco,
						status
					});
				}

				const insertedTasks = new Set<string>();
				for (const p of planned) {
					const id = taskIdFor(p.row.id);
					const row = { ...p.row, group_id: p.row.group_id ? groupIdFor(p.row.group_id) : null };
					const status = existingTaskIdByLegacy.has(p.row.id)
						? count('tasks', 0)
						: count('tasks', insertTask.run(row).changes);
					if (status === 'inserted') insertedTasks.add(id);
					taskLines.push({
						puckstackId: p.row.id,
						id,
						title: p.row.title,
						group: row.group_id,
						stepIndex: p.row.step_index,
						from: p.source.state,
						to: p.row.state,
						size: p.row.size,
						rewardEco: p.row.reward_eco,
						paidEco: p.paidEco,
						creator: p.creator,
						assignee: p.assignee,
						status,
						comments: [],
						events: [],
						proofs: [],
						dependsOn: p.dependsOn
					});
				}

				planned.forEach((p, i) => {
					const id = taskIdFor(p.row.id);
					const line = taskLines[i];
					for (const dep of p.dependsOn)
						count('dependencies', insertDependency.run(id, taskIdFor(dep)).changes);
					for (const proof of p.proofs) {
						const names = proof.images.filter(
							(img) => img.name && stored.has(proofImageKey(id, img.name))
						);
						const listed = rollback
							? proof.images.filter((img) => img.name).map((img) => img.name as string)
							: names.map((img) => img.name as string);
						const status = count(
							'proofs',
							insertProof.run(
								proof.id,
								id,
								proof.submitted_by,
								proof.body_md,
								JSON.stringify(proof.links),
								JSON.stringify(listed),
								proof.created_at
							).changes
						);
						line.proofs.push({
							id: proof.id,
							links: proof.links.length,
							images: proof.images.map((img) => ({
								sourceKey: img.sourceKey,
								name: img.name,
								status: img.status
							})),
							status
						});
					}
					for (const e of p.events) {
						const status = count(
							'events',
							insertEvent.run(e.id, id, e.action, e.actor_id, e.metadata, e.created_at).changes
						);
						line.events.push({ id: e.id, from: e.source, to: e.action, status });
					}
					for (const c of p.comments) {
						const status = count(
							'comments',
							insertComment.run(c.id, id, c.user_id, c.body_md, c.created_at).changes
						);
						line.comments.push({ id: c.id, author: c.author, status });
					}
				});

				// --- Verify ---
				const stateStmt = target.prepare('SELECT state FROM tasks WHERE legacy_puckstack_id = ?');
				for (const p of planned) {
					if (collided.has(p.row.id)) continue;
					const found = stateStmt.get(p.row.id) as { state: string } | undefined;
					if (!found) {
						problems.push(`Task ${p.row.id}: not in the database after the import`);
						continue;
					}
					targetCounts[found.state] = (targetCounts[found.state] ?? 0) + 1;
					if (insertedTasks.has(taskIdFor(p.row.id)) && found.state !== p.row.state) {
						problems.push(`Task ${p.row.id}: written as ${found.state}, planned ${p.row.state}`);
					}
				}
				if (!rollback) {
					for (const p of planned) {
						const id = taskIdFor(p.row.id);
						for (const proof of p.proofs) {
							for (const img of proof.images) {
								if (img.name && !stored.has(proofImageKey(id, img.name))) {
									problems.push(`Proof ${proof.id}: image ${img.name} is not stored`);
								}
							}
						}
					}
				}
				const after = money();
				if (
					after.entries !== before.entries ||
					after.eco !== before.eco ||
					after.xp !== before.xp
				) {
					problems.push('Ledger rows or user balances changed during the import');
				}

				if (dryRun || problems.length > 0) throw new Rollback();
			})
			.immediate();
	} catch (err) {
		if (!(err instanceof Rollback)) throw err;
	}

	const sourceCounts: Record<string, number> = {};
	for (const t of ps.tasks) sourceCounts[t.state] = (sourceCounts[t.state] ?? 0) + 1;

	return {
		dryRun,
		rolledBack: dryRun || problems.length > 0,
		workspace: { slug: workspace.slug, id: workspace.id },
		withImages: images !== null,
		people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
		groups: groupLines,
		tasks: taskLines,
		rows,
		images: imageCounts,
		counts: { source: sourceCounts, target: targetCounts },
		checkByHand,
		warnings,
		problems
	};
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function fmtCounts(c: Record<string, number>): string {
	const entries = Object.entries(c).sort(([a], [b]) => a.localeCompare(b));
	return entries.length ? entries.map(([k, v]) => `${k} ${v}`).join(', ') : 'none';
}

export function formatReport(r: PuckstackReport): string {
	const out: string[] = [];
	// "new" in a dry run or a rolled-back run means "would be new".
	const mark = (s: RowStatus) => (s === 'inserted' ? 'new ' : 'had ');
	out.push(
		`Puckstack import — ${r.dryRun ? 'DRY RUN (rolled back)' : r.rolledBack ? 'REAL RUN, ROLLED BACK' : 'REAL RUN'}`
	);
	out.push(
		`Workspace ${r.workspace.slug} (${r.workspace.id})${r.withImages ? '' : ' — without images (--no-images)'}`
	);
	out.push(
		`Rows (new / already present): ${Object.entries(r.rows)
			.map(([k, v]) => `${k} ${v.inserted}/${v.present}`)
			.join(', ')}`
	);
	out.push(
		`Images: ${r.images.copied} copied, ${r.images.wouldCopy} to copy, ${r.images.present} already stored, ${r.images.leftBehind} left behind`
	);
	out.push(`Puckstack states: ${fmtCounts(r.counts.source)}`);
	out.push(`Board states:     ${fmtCounts(r.counts.target)}`);
	const done = r.tasks.filter((t) => t.to === 'done');
	out.push(
		`Finished tasks with their payment in the ledger: ${done.filter((t) => t.paidEco !== null).length} of ${done.length}`
	);

	out.push('', `People (${r.people.length}):`);
	for (const p of r.people) {
		out.push(
			`  ${p.userId ? ' ' : '!'} ${p.name} [${p.puckstackId}] ${p.how}${p.userId ? ` → ${p.userId}` : ''} — ${p.roles.join(', ')}`
		);
	}

	out.push('', `Tasks with steps (${r.groups.length}):`);
	for (const g of r.groups) {
		out.push(
			`  ${mark(g.status)}${g.id} "${g.title}": ${g.steps} step(s), bonus ${g.bonusEco} ECO`
		);
	}

	out.push('', `Tasks (${r.tasks.length}):`);
	for (const t of r.tasks) {
		const step = t.group ? ` step ${(t.stepIndex ?? 0) + 1} of ${t.group}` : '';
		out.push(`  ${mark(t.status)}${t.id} "${t.title}"${step}`);
		const paid =
			t.paidEco !== null
				? `, paid ${t.paidEco} ECO`
				: t.to === 'done'
					? ', NO PAYMENT FOUND in the ledger'
					: '';
		out.push(`        ${t.from} → ${t.to}, ${t.size} ${t.rewardEco} ECO${paid}`);
		out.push(`        posted by ${t.creator}${t.assignee ? `; assignee ${t.assignee}` : ''}`);
		if (t.dependsOn.length) out.push(`        starts after ${t.dependsOn.join(', ')}`);
		for (const p of t.proofs) {
			out.push(
				`        proof ${mark(p.status)}${p.id}: ${p.links} link(s), ${p.images.length} image(s)`
			);
			for (const img of p.images) {
				out.push(
					`          image ${img.status}: ${img.sourceKey}${img.name ? ` → tasks/${t.id}/${img.name}` : ''}`
				);
			}
		}
		for (const c of t.comments) out.push(`        comment ${mark(c.status)}${c.id} by ${c.author}`);
		for (const e of t.events)
			out.push(`        event ${mark(e.status)}${e.id}: ${e.from} → ${e.to}`);
	}

	out.push('', `Check by hand (${r.checkByHand.length}):`);
	for (const c of r.checkByHand) out.push(`  ${c}`);
	out.push('', `Warnings (${r.warnings.length}):`);
	for (const w of r.warnings) out.push(`  ${w}`);
	out.push(
		'',
		r.problems.length === 0
			? 'Verification passed.'
			: `Verification FAILED (${r.problems.length}), database rolled back:`
	);
	for (const p of r.problems) out.push(`  ${p}`);
	// Titles, names and URLs come from Puckstack users: no escape sequences
	// reach the operator's terminal.
	return out.join('\n').replace(CONTROL, '\uFFFD');
}

/** C0 and C1 control characters other than the line break. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;
