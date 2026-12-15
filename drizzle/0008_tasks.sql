-- The task board: tasks, tasks with steps, proofs, reviews, history, comments.
--
-- APPLY WITH sqlite3 -bail, as with 0002 through 0007:
--
--     sqlite3 -bail "$PROD_DB" < drizzle/0008_tasks.sql
--
-- Without -bail the shell prints each error and carries on, so the COMMIT at
-- the end commits whatever succeeded. With it, the first error aborts and the
-- open transaction is rolled back.
--
-- Deliberately absent from drizzle/meta/_journal.json, for the reason given at
-- the top of 0002: `__drizzle_migrations` is empty in this project, so
-- `drizzle-kit migrate` would try to replay 0000 and 0001.
--
-- Re-runnable: it only creates tables and indexes, each IF NOT EXISTS.
--
-- CUTOVER ONLY. Apply after 0007_ledger.sql on cutover night, then run the
-- Puckstack importer (scripts/import-puckstack.ts, PR 4), and only then merge
-- the ledger and task board PRs.
--
-- Inspect before applying:
--
--     SELECT name FROM sqlite_master WHERE name LIKE 'task%';   -- empty
--
-- Inspect after:
--
--     SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'task%';
--     -- task_comments, task_dependencies, task_events, task_groups,
--     -- task_proofs, task_reviews, tasks
--     SELECT count(*) FROM tasks;                                 -- 0 before the import

BEGIN TRANSACTION;

-- The title and finishing bonus that tie the steps of one task together.
-- No description: step 1's description says what the work is for.
CREATE TABLE IF NOT EXISTS task_groups (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  -- 10% of the steps' base ECO, fixed at creation.
  bonus_eco INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  archived_at INTEGER,
  -- The Puckstack quest id, for the importer and the legacy redirect.
  legacy_puckstack_id TEXT UNIQUE
);

-- One task, or one step of a group.
-- state: open | taken | overdue | in_review | changes_requested | done |
--        cancelled | archived  (a TypeScript union, not a CHECK)
-- who_can_take: everyone | some_experience | experienced | steward | admin
-- size: trivial | easy | medium | hard; reward_eco is its base ECO, copied at
-- creation so changing the size table never rewrites old tasks.
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT REFERENCES task_groups(id) ON DELETE CASCADE,
  step_index INTEGER,
  title TEXT NOT NULL,
  description_md TEXT NOT NULL,
  deliverable TEXT NOT NULL,
  size TEXT NOT NULL,
  reward_eco INTEGER NOT NULL,
  who_can_take TEXT NOT NULL DEFAULT 'everyone',
  state TEXT NOT NULL DEFAULT 'open',
  creator_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  assignee_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  taken_at INTEGER,
  due_at INTEGER,
  -- Set when the current assignee's first proof arrived by due_at.
  bonus_earned INTEGER NOT NULL DEFAULT 0,
  -- Set when the task went overdue; cleared when it goes back to the list.
  went_overdue INTEGER NOT NULL DEFAULT 0,
  legacy_creator_name TEXT,
  legacy_assignee_name TEXT,
  reviews_required INTEGER NOT NULL DEFAULT 1,
  takeover_requested_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  takeover_requested_at INTEGER,
  submitted_at INTEGER,
  completed_at INTEGER,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- The Puckstack task id, for the importer and the legacy redirect.
  legacy_puckstack_id TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS tasks_state ON tasks (state);
CREATE INDEX IF NOT EXISTS tasks_assignee_state ON tasks (assignee_id, state);
CREATE INDEX IF NOT EXISTS tasks_group_step ON tasks (group_id, step_index);

-- "Starts after" between steps of the same group.
CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on_task_id)
);

-- Each time work is sent in. `links` and `images` are JSON arrays; images are
-- file names, stored at tasks/<task_id>/<name> in object storage.
CREATE TABLE IF NOT EXISTS task_proofs (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  submitted_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  body_md TEXT NOT NULL,
  links TEXT NOT NULL DEFAULT '[]',
  images TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS task_proofs_task_created ON task_proofs (task_id, created_at);

-- A reviewer's decision on one proof: approve | changes.
CREATE TABLE IF NOT EXISTS task_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  proof_id TEXT NOT NULL REFERENCES task_proofs(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  decision TEXT NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS task_reviews_proof_reviewer
  ON task_reviews (proof_id, reviewer_id);

-- History on the task page. Payouts and penalties name their event row as the
-- ledger source, so an event can pay at most once.
CREATE TABLE IF NOT EXISTS task_events (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  metadata TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS task_events_task_created ON task_events (task_id, created_at);

CREATE TABLE IF NOT EXISTS task_comments (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  body_md TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS task_comments_task_created ON task_comments (task_id, created_at);

COMMIT;
