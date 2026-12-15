/**
 * A small Puckstack database for the importer's specs.
 *
 * The DDL is Puckstack's own: the tables the importer reads, as
 * `sqlite3 .schema` prints them for a database migrated through Puckstack's
 * `drizzle/0010_large_valkyrie.sql` (production runs 2dccaf3, which includes
 * it). History metadata is written the way Puckstack writes it —
 * `JSON.stringify` into a drizzle JSON column — so it is stored double-encoded.
 */
import Database from 'better-sqlite3';

export const PUCKSTACK_DDL = `
CREATE TABLE \`users\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`name\` text NOT NULL,
	\`email\` text,
	\`email_verified\` integer DEFAULT false,
	\`image\` text,
	\`github_id\` text,
	\`created_at\` integer NOT NULL,
	\`updated_at\` integer NOT NULL
, \`is_internal\` integer DEFAULT false);
CREATE UNIQUE INDEX \`users_github_id_unique\` ON \`users\` (\`github_id\`);
CREATE TABLE \`workspaces\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`slug\` text NOT NULL,
	\`name\` text NOT NULL,
	\`created_by\` text NOT NULL,
	\`created_at\` integer NOT NULL, \`icon_path\` text, \`allow_member_invites\` integer DEFAULT true NOT NULL, \`leaderboard_period\` text DEFAULT 'monthly' NOT NULL,
	FOREIGN KEY (\`created_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE UNIQUE INDEX \`workspaces_slug_unique\` ON \`workspaces\` (\`slug\`);
CREATE TABLE \`workspace_members\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`workspace_id\` text NOT NULL,
	\`user_id\` text NOT NULL,
	\`role\` text DEFAULT 'member' NOT NULL,
	\`joined_at\` integer NOT NULL,
	FOREIGN KEY (\`workspace_id\`) REFERENCES \`workspaces\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE \`quests\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`workspace_id\` text NOT NULL,
	\`title\` text NOT NULL,
	\`description\` text,
	\`reward_bonus_eco\` integer DEFAULT 0 NOT NULL,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`workspace_id\`) REFERENCES \`workspaces\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE \`tasks\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`workspace_id\` text NOT NULL,
	\`creator_id\` text NOT NULL,
	\`assignee_id\` text,
	\`quest_id\` text,
	\`state\` text DEFAULT 'draft' NOT NULL,
	\`kind\` text DEFAULT 'task' NOT NULL,
	\`priority\` integer DEFAULT 0 NOT NULL,
	\`reward_eco\` integer DEFAULT 0 NOT NULL,
	\`reward_eco_current\` integer DEFAULT 0 NOT NULL,
	\`level_required\` integer,
	\`permission_required\` text,
	\`created_at\` integer NOT NULL,
	\`updated_at\` integer NOT NULL,
	\`archived_at\` integer, sequence INTEGER, \`takeover_requested_by\` text REFERENCES users(id), \`takeover_requested_at\` integer,
	FOREIGN KEY (\`workspace_id\`) REFERENCES \`workspaces\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`creator_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`assignee_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`quest_id\`) REFERENCES \`quests\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE INDEX \`tasks_workspace_state_idx\` ON \`tasks\` (\`workspace_id\`,\`state\`);
CREATE INDEX \`tasks_assignee_idx\` ON \`tasks\` (\`assignee_id\`);
CREATE TABLE \`task_details\` (
	\`task_id\` text PRIMARY KEY NOT NULL,
	\`title\` text NOT NULL,
	\`summary\` text NOT NULL,
	\`description_md\` text,
	\`deliverable\` text,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE \`task_deadlines\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`task_id\` text NOT NULL,
	\`deadline_at\` integer NOT NULL,
	\`reward_multiplier\` real DEFAULT 1 NOT NULL,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE \`task_history\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`task_id\` text NOT NULL,
	\`action\` text NOT NULL,
	\`actor_id\` text,
	\`metadata\` text,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`actor_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE INDEX \`task_history_task_idx\` ON \`task_history\` (\`task_id\`);
CREATE TABLE \`task_comments\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`task_id\` text NOT NULL,
	\`user_id\` text NOT NULL,
	\`comment\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`task_approvals\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`task_id\` text NOT NULL,
	\`user_id\` text NOT NULL,
	\`vote\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`task_disputes\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`task_id\` text NOT NULL,
	\`raised_by\` text NOT NULL,
	\`reason\` text NOT NULL,
	\`resolved_by\` text,
	\`resolution\` text,
	\`created_at\` integer NOT NULL,
	\`resolved_at\` integer,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`raised_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`resolved_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE \`quest_dependencies\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`quest_id\` text NOT NULL,
	\`task_id\` text NOT NULL,
	\`depends_on_task_id\` text NOT NULL,
	FOREIGN KEY (\`quest_id\`) REFERENCES \`quests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`depends_on_task_id\`) REFERENCES \`tasks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE TABLE \`quest_comments\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`quest_id\` text NOT NULL,
	\`user_id\` text NOT NULL,
	\`comment\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`quest_id\`) REFERENCES \`quests\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
);
`;

export interface PsTaskInput {
	id: string;
	creator: string;
	state?: string;
	assignee?: string | null;
	quest?: string | null;
	sequence?: number | null;
	reward?: number;
	/** `reward_eco_current`: the reward with the multiplier still in it. Defaults to `reward`. */
	rewardCurrent?: number;
	level?: number | null;
	title?: string;
	summary?: string;
	description?: string | null;
	deliverable?: string | null;
	createdAt?: number;
	updatedAt?: number;
	archivedAt?: number | null;
	takeoverBy?: string | null;
	takeoverAt?: number | null;
	workspace?: string;
}

/** A Puckstack database with an `ecohubs` workspace (`ws-eco`) and a test one (`ws-test`). */
export function createPuckstackDb(start = 1_765_000_000) {
	const db = new Database(':memory:');
	db.pragma('foreign_keys = ON');
	db.exec(PUCKSTACK_DDL);
	let seq = 0;
	const id = (prefix: string) => `${prefix}-${String(++seq).padStart(4, '0')}`;

	const api = {
		db,
		user(userId: string, name: string, email: string | null = null) {
			db.prepare(
				'INSERT INTO users (id, name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
			).run(userId, name, email, start, start);
			return api;
		},
		workspace(wsId: string, slug: string, createdBy: string) {
			db.prepare(
				'INSERT INTO workspaces (id, slug, name, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
			).run(wsId, slug, slug, createdBy, start);
			return api;
		},
		quest(q: {
			id: string;
			title: string;
			description?: string | null;
			bonus?: number;
			workspace?: string;
			createdAt?: number;
		}) {
			db.prepare(
				'INSERT INTO quests (id, workspace_id, title, description, reward_bonus_eco, created_at) VALUES (?, ?, ?, ?, ?, ?)'
			).run(
				q.id,
				q.workspace ?? 'ws-eco',
				q.title,
				q.description ?? null,
				q.bonus ?? 0,
				q.createdAt ?? start
			);
			return api;
		},
		task(t: PsTaskInput) {
			const createdAt = t.createdAt ?? start;
			db.prepare(
				`INSERT INTO tasks (id, workspace_id, creator_id, assignee_id, quest_id, state, kind, reward_eco,
				   reward_eco_current, level_required, created_at, updated_at, archived_at, sequence,
				   takeover_requested_by, takeover_requested_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			).run(
				t.id,
				t.workspace ?? 'ws-eco',
				t.creator,
				t.assignee ?? null,
				t.quest ?? null,
				t.state ?? 'open',
				t.quest ? 'quest_task' : 'task',
				t.reward ?? 100,
				t.rewardCurrent ?? t.reward ?? 100,
				t.level ?? null,
				createdAt,
				t.updatedAt ?? createdAt,
				t.archivedAt ?? null,
				t.sequence ?? null,
				t.takeoverBy ?? null,
				t.takeoverAt ?? null
			);
			db.prepare(
				'INSERT INTO task_details (task_id, title, summary, description_md, deliverable) VALUES (?, ?, ?, ?, ?)'
			).run(
				t.id,
				t.title ?? `Task ${t.id}`,
				t.summary ?? '',
				t.description === undefined ? '<p>Do the work described here.</p>' : t.description,
				t.deliverable === undefined ? 'A photo of the result' : t.deliverable
			);
			return api;
		},
		deadline(taskId: string, deadlineAt: number, multiplier = 1.25, createdAt = start) {
			db.prepare(
				'INSERT INTO task_deadlines (id, task_id, deadline_at, reward_multiplier, created_at) VALUES (?, ?, ?, ?, ?)'
			).run(id('dl'), taskId, deadlineAt, multiplier, createdAt);
			return api;
		},
		/** Stored the way Puckstack stores it: a JSON string holding JSON. */
		history(
			taskId: string,
			action: string,
			actor: string | null,
			at: number,
			metadata: object = {},
			historyId = id('h')
		) {
			db.prepare(
				'INSERT INTO task_history (id, task_id, action, actor_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)'
			).run(historyId, taskId, action, actor, JSON.stringify(JSON.stringify(metadata)), at);
			return api;
		},
		comment(taskId: string, userId: string, text: string, at: number, commentId = id('c')) {
			db.prepare(
				'INSERT INTO task_comments (id, task_id, user_id, comment, created_at) VALUES (?, ?, ?, ?, ?)'
			).run(commentId, taskId, userId, text, at);
			return api;
		},
		questComment(questId: string, userId: string, text: string, at: number, commentId = id('qc')) {
			db.prepare(
				'INSERT INTO quest_comments (id, quest_id, user_id, comment, created_at) VALUES (?, ?, ?, ?, ?)'
			).run(commentId, questId, userId, text, at);
			return api;
		},
		dependency(questId: string, taskId: string, dependsOn: string) {
			db.prepare(
				'INSERT INTO quest_dependencies (id, quest_id, task_id, depends_on_task_id) VALUES (?, ?, ?, ?)'
			).run(id('qd'), questId, taskId, dependsOn);
			return api;
		},
		dispute(
			taskId: string,
			raisedBy: string,
			reason: string,
			at: number,
			resolvedAt: number | null = null,
			disputeId = id('d')
		) {
			db.prepare(
				'INSERT INTO task_disputes (id, task_id, raised_by, reason, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?)'
			).run(disputeId, taskId, raisedBy, reason, at, resolvedAt);
			return api;
		}
	};
	return api;
}

export type PuckstackFixture = ReturnType<typeof createPuckstackDb>;
