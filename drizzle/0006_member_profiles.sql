-- Member profiles for the directory, and contact requests between members.
--
-- APPLY WITH sqlite3 -bail, as with 0002 through 0005:
--
--     sqlite3 -bail "$PROD_DB" < drizzle/0006_member_profiles.sql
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
-- stops at "duplicate column name" and changes nothing. Check
-- `PRAGMA table_info(user);` before re-running a partial one.
--
-- No data migration. Every existing member starts with contact_mode 'nobody'
-- and empty new fields; the profile editor offers their application answers as
-- prefills, and nothing is shown to other members until they save.
--
-- `languages` is untouched: it stays comma-separated text.

BEGIN TRANSACTION;

-- Profile text and tags. JSON columns hold arrays of fixed ids or short
-- strings; the server validates them (see $lib/server/profile-fields.ts).
ALTER TABLE user ADD COLUMN why_joined TEXT;
ALTER TABLE user ADD COLUMN time_per_week TEXT;
ALTER TABLE user ADD COLUMN experience_areas TEXT;
ALTER TABLE user ADD COLUMN experience_custom TEXT;
ALTER TABLE user ADD COLUMN hoping_to_learn TEXT;
ALTER TABLE user ADD COLUMN profile_values TEXT;
ALTER TABLE user ADD COLUMN projects TEXT;

-- Who can see the contact details below: 'nobody' | 'request' | 'all'.
-- NOT NULL with a default, so every existing row reads 'nobody' at once.
ALTER TABLE user ADD COLUMN contact_mode TEXT NOT NULL DEFAULT 'nobody';
-- NULL means "use the account email".
ALTER TABLE user ADD COLUMN contact_email TEXT;
ALTER TABLE user ADD COLUMN discord_username TEXT;
ALTER TABLE user ADD COLUMN whatsapp TEXT;
ALTER TABLE user ADD COLUMN telegram TEXT;

-- One member asking another for their contact details.
-- status: 'open' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | 'revoked'
-- Open requests older than 30 days are marked 'expired' lazily, at the start of
-- every request operation, rather than by a scheduled job.
CREATE TABLE contact_requests (
  id TEXT PRIMARY KEY NOT NULL,
  requester_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  answered_at INTEGER
);

-- Home lists a receiver's open requests; "Sharing with" lists accepted ones.
CREATE INDEX contact_requests_receiver_status
  ON contact_requests (receiver_id, status);
-- The 10-a-day limit counts a requester's recent rows.
CREATE INDEX contact_requests_requester_created
  ON contact_requests (requester_id, created_at);
-- At most one open request per pair. Two concurrent sends race to this index
-- and the loser gets a constraint error instead of a duplicate.
CREATE UNIQUE INDEX contact_requests_open_unique
  ON contact_requests (requester_id, receiver_id) WHERE status = 'open';

COMMIT;
