-- Boosts and thanks: members giving ECO they already have to one another.
--
-- APPLY WITH sqlite3 -bail, as with 0002 through 0008:
--
--     sqlite3 -bail "$PROD_DB" < drizzle/0009_boost_thanks.sql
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
-- AFTER CUTOVER. Needs `tasks` from 0008_tasks.sql. Apply it before merging
-- the boost and thanks PR, once the ledger and task board PRs are in.
--
-- Inspect before applying:
--
--     SELECT name FROM sqlite_master WHERE name = 'tasks';                     -- tasks
--     SELECT name FROM sqlite_master WHERE name IN ('task_boosts', 'thanks');  -- empty
--
-- Inspect after:
--
--     SELECT name FROM sqlite_master WHERE name IN ('task_boosts', 'thanks');  -- both
--     SELECT count(*) FROM task_boosts;                                        -- 0
--     SELECT count(*) FROM thanks;                                             -- 0

BEGIN TRANSACTION;

-- ECO a member put on a task. It left their balance when they gave it and is
-- held here until the task is approved (paid_at: it went to the person who did
-- it) or cancelled (refunded_at: it went back). Both null: still held.
-- The row is the ledger source of the boost, its payout and its refund.
CREATE TABLE IF NOT EXISTS task_boosts (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  eco INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  refunded_at INTEGER
);
CREATE INDEX IF NOT EXISTS task_boosts_task ON task_boosts (task_id);

-- A public thank-you from one member to another, with 0 or more ECO. The row
-- is the ledger source of both sides. A steward can hide one; the ECO stays.
CREATE TABLE IF NOT EXISTS thanks (
  id TEXT PRIMARY KEY NOT NULL,
  from_user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  to_user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  eco INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL,
  -- The done task it is for, when it was sent from one.
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  hidden_by TEXT REFERENCES user(id) ON DELETE SET NULL,
  hidden_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS thanks_created ON thanks (created_at);
CREATE INDEX IF NOT EXISTS thanks_to_created ON thanks (to_user_id, created_at);
-- The daily limit sums what one person gave.
CREATE INDEX IF NOT EXISTS thanks_from_created ON thanks (from_user_id, created_at);
CREATE INDEX IF NOT EXISTS thanks_task ON thanks (task_id);

COMMIT;
