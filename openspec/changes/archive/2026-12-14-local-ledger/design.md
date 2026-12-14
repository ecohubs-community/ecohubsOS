## Context

Source of the plan: the Claude Doc "Moving tasks from Puckstack into ecohubsOS" (sections Target model, Replacing Offcoin, Data migration, Cutover runbook, Build order, Tests per PR). This is PR 2 of that build order, `feat/ledger`. PR 3 (the task board) stacks on this branch and PR 4 (Puckstack importer) reuses the identity resolver.

Today `user.offcoin_xp / offcoin_eco / offcoin_level` cache Offcoin. They are written by the Offcoin webhook, `/api/offcoin/member`, the level sync, grants and video rewards, and read by 17 files. Offcoin members are addressed by `puckstack:{workspace}:{userId}` or the older `puckstack:{userId}`, derived from `user.puckstack_user_id`, so members without a Puckstack id cannot be paid or granted to.

Production counts (14 Dec 2026): 35 Offcoin members in the `ecohubs` tenant, 70 ECO and 86 XP transactions; the `ecohubsos` tenant is linked to `ecohubs` in shared mode, so every write from either app lands on `ecohubs` members with `tenant_id = ecohubs`. 34 ecohubsOS users, 29 with a Puckstack id. Six Offcoin members have no ecohubsOS account and all have 0 ECO and 0 XP.

Constraints:

- better-sqlite3 is synchronous; Drizzle transactions on it must be synchronous (`.run()`, `.all()`, `.get()`), with no `await` inside.
- Production does not enable `PRAGMA foreign_keys`, so a missing user must be caught by the code, not by a foreign key.
- Migrations are hand-written SQL applied with `sqlite3 -bail`, kept out of `drizzle/meta/_journal.json`.
- A merge to `main` deploys at once. This PR stays a draft until cutover night.

## Goals / Non-Goals

**Goals:**

- One module, `$lib/server/ledger.ts`, through which every runtime ECO and XP change goes, with the cache updated in the same transaction.
- A payout can never land twice: idempotency is a unique index on the causing event, not control flow.
- No `offcoin*` cache read or write outside the importer.
- An importer that can be rehearsed against copies, run twice safely, and proves cache = ledger sum = Offcoin balance.

**Non-Goals:**

- Tasks, boosts and thanks (PRs 3 and 8). `spend()` lands here with tests but has no caller yet.
- The Puckstack importer (PR 4), beyond the shared resolver.
- Removing `offcoin.ts`, `@offcoin/sdk`, the `OFFCOIN_*` and `PUCKSTACK_*` env, the Discord alias mirror, the exit's Offcoin fallback for the Discord id, Puckstack onboarding and activity (PR 6), and dropping the `offcoin_*` columns (PR 7).
- Releasing a member's held tasks on exit: tasks do not exist until PR 3.

## Decisions

### D1. Schema (`drizzle/0007_ledger.sql`)

```sql
ALTER TABLE user ADD COLUMN eco INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user ADD COLUMN xp  INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  eco INTEGER NOT NULL DEFAULT 0,      -- signed
  xp INTEGER NOT NULL DEFAULT 0,       -- signed
  kind TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  actor_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  reason TEXT,
  created_at INTEGER NOT NULL           -- unix seconds, like every other timestamp here
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_source_unique
  ON ledger_entries (kind, source_type, source_id, user_id);
CREATE INDEX IF NOT EXISTS ledger_entries_user_created
  ON ledger_entries (user_id, created_at);
```

`kind` is a TypeScript union (`task_reward`, `task_penalty`, `group_bonus`, `grant`, `video`, `boost`, `boost_payout`, `boost_refund`, `thanks`, `import`, `adjustment`), not a SQL `CHECK`: a check would force a table rebuild every time a kind is added. The migration does not seed `user.eco`/`user.xp` from the Offcoin cache; the importer rebuilds them from ledger sums. Rows may carry `eco = 0 AND xp = 0` (a penalty against an empty balance still records that it was applied, so it cannot be applied again).

Alternative rejected: two tables, one per currency, as Offcoin has. One row per event with both amounts makes "what did this grant give" one row, and lets the cache update be one statement.

### D2. Ledger API

All writers have a transaction form that takes the caller's `tx` (sync) and a standalone form that opens its own transaction:

- `creditTx(tx, userId, { eco, xp, kind, source: { type, id }, actorId, reason, at })` → `{ entry, duplicate, before, after }`. Amounts are non-negative integers, at least one positive. Inserts with `ON CONFLICT DO NOTHING RETURNING`; on conflict it reads the existing row, returns `duplicate: true` and touches nothing else. Otherwise `UPDATE user SET eco = eco + ?, xp = xp + ? … RETURNING`; zero rows (unknown user) throws, rolling the insert back.
- `debitTx(…)`: same input, amounts taken. Reads the balance in the transaction and takes `min(amount, balance)` of each currency, so neither goes below zero; the row records what was actually taken (negative amounts).
- `spendTx(tx, userId, { eco, kind, source, … })`: inserts the row, then `UPDATE user SET eco = eco - ? WHERE id = ? AND eco >= ?`; zero rows throws `InsufficientBalanceError`, which rolls back the caller's whole transaction (the boost or thanks row with it). Two spends at once cannot take more than the balance. A duplicate source returns without spending.
- `zeroBalancesTx(tx, userId, { source, reason, actorId })`: one `adjustment` row of minus the current ECO and XP.
- `credit`, `debit`, `spend`, `zeroBalances`: the same, each in `db.transaction`.
- `balances(userId)` → `{ eco, xp, level, progress }`; `toBalances({ eco, xp })` is the pure part, in `balances.utils.ts` so the client could use it.

Input validation throws `RangeError` (programmer error): non-integer, negative, both zero for a credit or spend.

### D3. Promotion after XP

`credit()` returns `promotion: Promise<PromotionOutcome> | null`: after the transaction commits, if the credit added XP and was not a duplicate, it calls `promoteIfEligible(userId)`, which reads the level from the row itself: a level passed in by the caller could be stale by the time a concurrent promotion finishes. Callers that used `creditTx` inside their own transaction call `promoteAfterCredit(result)` after it commits. `promoteIfEligible` checks level, status and role locally before any Authentik call, so calling it on every XP credit costs a read. Request handlers do not await it (`void`), matching the old webhook, which promoted out of band.

The retry: `hooks.server.ts` calls `retryPromotionIfDue(user)` for an active trial member whose `getLevel(user.xp)` reaches `POLICY.levels.memberFromLevel`. It takes the clock and the promoter as parameters (defaults: now, `promoteIfEligible`) so the throttle is unit-tested without Authentik. It is throttled in process memory to one attempt per member per 15 minutes, so a promotion that keeps failing (no Authentik user, say) costs one Authentik round trip per quarter hour, not one per request. Fire-and-forget.

A credit's promotion and the hooks retry can fire for the same member at the same moment; both would pass the eligibility read before either writes, and the member would get two `membership_events` rows. `promoteIfEligible` therefore shares one in-flight promise per user (the app is one Node process), so concurrent callers get the same outcome.

The reason text on `membership_events` becomes `Reached Level N`.

Alternative rejected: awaiting promotion inside `credit()`. It would make a grant wait on Authentik and turn an Authentik outage into a failed grant.

### D4. Sources are the causing event

| Writer            | kind         | source                                                  |
| ----------------- | ------------ | ------------------------------------------------------- |
| Steward grant     | `grant`      | `reward_grant` / the `reward_grants` row                |
| Video reward      | `video`      | `wayfinder_watch` / the watch row                       |
| Exit              | `adjustment` | `membership_event` / the exit's `membership_events` row |
| Import, ECO       | `import`     | `offcoin_token_tx` / Offcoin transaction id             |
| Import, XP        | `import`     | `offcoin_xp_tx` / Offcoin transaction id                |
| Import correction | `adjustment` | `offcoin_member` / Offcoin member id                    |

`reward_grants` keeps who and why; its ledger row is found by source, so no new column is needed. The `offcoin_*_tx_id` columns on `reward_grants` and `wayfinder_watches` stay; the importer reports any id that has no imported ledger row.

### D5. Grants

`grantReward` keeps its checks (NaN, positive, per-grant cap, reason, self-grant, daily cap, exited) and drops "has not connected Offcoin". The daily-cap sum, the `reward_grants` insert and `creditTx` run in one synchronous transaction, so a grant either fully lands or not at all (the partial-grant error paths go), and two grants sent at once by the same steward can no longer both pass the cap, which they could while the sum was read before the Offcoin calls. `levelledUp` compares `getLevel(before.xp)` with `getLevel(after.xp)`. Then promotion, participation and the Discord post, as before. `/api/rewards` lists every member who has not exited, except the caller.

### D6. Wayfinder rewards

`rewardVideoWatch` runs the claim (`UPDATE … WHERE reward_claimed_at IS NULL`), the settlement fields and `creditTx` in one transaction. Nothing lands half-way any more, so a new payout can no longer get stuck between claim and settle. Members without a Puckstack id are paid. `settleUnclaimedRewards` is deleted together with its only caller, `/api/offcoin/connect`.

`backfillWayfinderRewards` becomes the cutover's "pay every unpaid watch once": it still creates the welcome-video row for everyone with `introWatchedAt`, then pays every watch row (any video) whose reward is unclaimed, skipping exited members (their balance was zeroed on the way out). Rows claimed but never settled from the Offcoin era are still reported, never retried. Dry run reports the same without writing.

### D7. Exit

`executeExit` stops deleting the Offcoin member. The exit's `membership_events` insert and `zeroBalancesTx` (with that row as source) run in one transaction right after the status change, so the history stays and a re-application starts at Level 0. `ExitResult.offcoinMemberDeleted` becomes `balancesZeroed`. The Offcoin fallback for the Discord id stays until PR 6 (after cutover it fails, which only matters for a member with no stored Discord id, and is reported as a warning already).

### D8. Reads

`getMemberContext` uses `getLevel(locals.user.xp)`. `locals.user` gains `eco` and `xp` and loses the `offcoin*` fields (server `AuthUser` in `app.d.ts`, populated in `hooks.server.ts`). The client `AuthUser` replaces `offcoinLevel` with `level`; both page loads that build it (`(app)` layout, onboarding) send it. The `(app)` layout also returns `balances` (from `toBalances(locals.user)`), which the header and Home card read; the `offcoin.svelte.ts` store and its client-side fetch go. The admin Members list returns `eco`, `xp`, `level` (never null now). The profile page returns `points` for everyone through `toBalances`. After a video reward is paid, the client calls `invalidateAll()` so the header shows the new balance at once (the old store never refreshed either, so this is a small gain, not a regression fix).

### D9. Deleted now, not in PR 6

The Offcoin webhook, `/api/offcoin/connect`, `/api/offcoin/member`, `/api/admin/level-sync`, `offcoin-snapshot.ts`, `level-sync.ts`, `offcoin.svelte.ts`, `/api/public/members` (with `MEMBERS_API_KEY`) and their specs. Each of these only fed the cache or promoted on an Offcoin level; leaving them would mean either keeping `offcoin*` reads or rewriting code that dies a week later. `/api/admin/promotion-sweep` (admin, `dryRun`) replaces the level sync's promotion backstop: it runs `promoteIfEligible` for every active trial member whose ledger level earns Member. `offcoin.ts` stays because the Discord callback and the exit still use it.

### D10. Participation

New source `xp` ("Earned XP"), written by grants and videos. `offcoin_xp` stays in `PARTICIPATION_SOURCES` with the label "Earned XP (Offcoin)" because existing rows store it.

### D11. Importer

Layout, so PR 4 can reuse the resolver and both run under plain `node` (type stripping, Node 24) without SvelteKit aliases:

- `src/lib/server/import/identity.ts`: pure resolver. Input: target users (`id`, `email`, `puckstackUserId`), the Puckstack workspace id, optionally Puckstack user emails. `resolveAliases(aliases)` and `resolvePuckstackUser(id)` return `{ userId, via: 'puckstack_id' | 'email' }` or `{ userId: null, puckstackUserId, reason }`. Order: scoped alias `puckstack:{workspace}:{id}` (only for our workspace), then legacy `puckstack:{id}`; that id to `user.puckstack_user_id`; failing that, the Puckstack email to a user's email ignoring case, never to a user linked to a different Puckstack id.
- `src/lib/server/import/offcoin.ts`: `importOffcoin({ offcoin, target, tenantSlug, workspaceId, puckstack?, dryRun })` with raw better-sqlite3 SQL. Relative imports with `.ts` extensions (allowed by `rewriteRelativeImportExtensions`), type-only imports as `import type`.
- `scripts/import-offcoin.ts`: CLI (`--offcoin-db`, `--target-db`, `--workspace-id` required; `--puckstack-db`, `--tenant` (default `ecohubs`), `--export`, `--dry-run`), opens Offcoin and Puckstack read-only, prints the report, writes achievements and permissions held to a JSON file, exits non-zero when verification fails.

Steps, in one transaction on the target, rolled back at the end on `--dry-run` (so a dry run runs exactly the real code) and on any verification problem (so a failed real run leaves the target as it was, rather than half-imported):

1. Find the tenant by slug; report its link mode and any tenants linked to it, and refuse independent-mode balances (`member_balances` rows) rather than ignore them.
2. Resolve each member of the tenant. Two Offcoin members resolving to one user is an error.
3. Insert one `import` row per transaction (`tenant_id` = the tenant) with the original amount, reason and date; `ON CONFLICT DO NOTHING`.
4. Per matched member, compare the sum of rows sourced from that member's transactions (plus an existing correction) with Offcoin's `token_balance` and `xp`; a difference becomes one `adjustment` row "Offcoin balance correction", listed in the report.
5. A matched user who has already exited (their Offcoin member survived a failed deletion) gets their history imported and then one `adjustment` row back to zero, source `offcoin_import_exited` / user id, reason "Membership had ended"; the report lists them.
6. Rebuild `user.eco` and `user.xp` for every user from ledger sums, then check cache = sum for every user.
7. Report matched members with Offcoin and ledger figures, corrections, unmatched members (flagged when they hold points), and `reward_grants` / `wayfinder_watches` transaction ids with no imported row.

Promotion pass and unpaid video watches are not in the script: they need the app's Authentik credentials and catalogue, and paying videos before step 7 of the runbook would break the "ECO equals Offcoin" check. They run right after the deploy (D6, D9).

### D12. Specs off the SDK mock

`rewards.db.spec`, `wayfinder-rewards.db.spec`, `wayfinder-backfill.db.spec` and `membership-exit.spec` assert on ledger rows in the fixture database. `level-sync.spec`, `offcoin/connect` and `offcoin/member` specs go with their modules. `offcoin.spec` tests the alias helpers in `offcoin.ts`, which stays until PR 6, so it keeps its mock.

## Risks / Trade-offs

- [Long-lived draft branch beside active work] → Rebase on `main` after each merge; PR 3 stacks on `feat/ledger`, so the branch name stays.
- [Promotion fails silently after a grant] → Hooks retry within 15 minutes of the member's next request; the admin sweep catches members who do not log in.
- [Process-memory throttle resets on deploy] → One extra Authentik attempt per eligible member per deploy; acceptable.
- [Offcoin changes between rehearsal and cutover] → Cutover imports fresh copies into a freshly migrated database; a correction that would need a second row is reported as a mismatch and fails verification.
- [Grants and videos between Offcoin freeze and deploy fail] → Accepted in the plan; unlikely within the hour.
- [Deleting routes here instead of PR 6] → They are dead after cutover anyway; rollback reverts the merge, which restores them.
- [Discord id fallback on exit fails after cutover] → Only affects members with no stored `discord_user_id`; reported as a warning; removed in PR 6.

## Migration Plan

Cutover night, after the Offcoin freeze and backups (runbook steps 3–4):

1. `sqlite3 -bail "$PROD_DB" < drizzle/0007_ledger.sql` (0008 for tasks follows from PR 3).
2. `node scripts/import-offcoin.ts --offcoin-db <copy> --target-db "$PROD_DB" --puckstack-db <copy> --workspace-id <id> --dry-run`, read the report, then run it without `--dry-run`. Keep both reports.
3. Verify (runbook step 7), then merge this PR.
4. After the deploy: `POST /api/admin/wayfinder-backfill` (dry run, then real) to pay every unpaid watch, then `POST /api/admin/promotion-sweep` (dry run, then real).

Rollback until members use the new board: restore the ecohubsOS backup and revert the merge.

## Open Questions

None blocking. The runbook text in the plan puts video payouts and the promotion pass before the deploy; this design moves them right after it (D11). The plan doc should be updated to match when this merges.
