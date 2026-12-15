-- Local ledger: every ECO and XP change, and the cached totals on `user`.
--
-- APPLY WITH sqlite3 -bail, as with 0002 through 0006:
--
--     sqlite3 -bail "$PROD_DB" < drizzle/0007_ledger.sql
--
-- Without -bail the shell prints each error and carries on, so the COMMIT at
-- the end commits whatever succeeded. With it, the first error aborts and the
-- open transaction is rolled back.
--
-- Deliberately absent from drizzle/meta/_journal.json, for the reason given at
-- the top of 0002: `__drizzle_migrations` is empty in this project, so
-- `drizzle-kit migrate` would try to replay 0000 and 0001.
--
-- NOT re-runnable: SQLite has no `ADD COLUMN IF NOT EXISTS`, so a second run
-- stops at "duplicate column name" and changes nothing.
--
-- CUTOVER ONLY. Apply this on cutover night, after Offcoin is frozen, then run
-- scripts/import-offcoin.ts, and only then merge the ledger PR. Every balance
-- starts at 0 here on purpose: the importer rebuilds `eco` and `xp` from the
-- imported ledger rows, so nothing is copied from the old offcoin_* columns.
--
-- Inspect before applying:
--
--     PRAGMA table_info(user);                  -- no `eco` or `xp` column yet
--     SELECT name FROM sqlite_master WHERE name = 'ledger_entries';  -- empty
--
-- Inspect after:
--
--     SELECT count(*), sum(eco), sum(xp) FROM user;   -- sums are 0
--     SELECT count(*) FROM ledger_entries;            -- 0

BEGIN TRANSACTION;

-- Cached totals, written in the same transaction as each ledger row
-- ($lib/server/ledger.ts). Level is computed from xp and never stored.
ALTER TABLE user ADD COLUMN eco INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user ADD COLUMN xp INTEGER NOT NULL DEFAULT 0;

-- Append-only. Amounts are signed; a row may carry ECO, XP or both.
-- kind: task_reward | task_penalty | group_bonus | grant | video | boost |
--       boost_payout | boost_refund | thanks | import | adjustment
-- (a TypeScript union, not a CHECK, so a new kind needs no table rebuild).
-- source_type / source_id name the event that caused the change: the grant
-- row, the watch row, the exit's membership event, the Offcoin transaction.
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  eco INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  actor_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  reason TEXT,
  created_at INTEGER NOT NULL
);

-- A payout can never land twice: the same event writes at most one row of a
-- kind per member. The ledger treats a conflict here as "already done".
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_source_unique
  ON ledger_entries (kind, source_type, source_id, user_id);
-- A member's history, newest first.
CREATE INDEX IF NOT EXISTS ledger_entries_user_created
  ON ledger_entries (user_id, created_at);

COMMIT;
