## 1. Schema

- [x] 1.1 Write `drizzle/0007_ledger.sql` in the repo's style (header, `-bail`, `BEGIN TRANSACTION`, `IF NOT EXISTS`, inspect queries)
- [x] 1.2 Add `user.eco`, `user.xp` and `ledgerEntries` to `schema.ts`
- [x] 1.3 Add both to the fixture DDL, `ledger_entries` to `FIXTURE_TABLES`; `seedUser` takes eco/xp
- [x] 1.4 Verify the migration on a scratch copy: applies once, fails loudly the second time

## 2. Ledger module

- [x] 2.1 `toBalances` in `balances.utils.ts`
- [x] 2.2 `$lib/server/ledger.ts`: `creditTx`/`credit`, `debitTx`/`debit`, `spendTx`/`spend`, `zeroBalancesTx`/`zeroBalances`, `balances`, `promoteAfterCredit`, `InsufficientBalanceError`
- [x] 2.3 `promotion.ts`: reason "Reached Level N", `retryPromotionIfDue` with a 15-minute in-process throttle, one in-flight promotion per user
- [x] 2.4 Fixture specs: credit, debit floor, spend refusal and rollback, zero balances, duplicate sources, invalid amounts, unknown user, promotion called after XP only, retry throttle, concurrent promotions
- [x] 2.5 Push `feat/ledger` once the schema and ledger exist

## 3. Writers

- [x] 3.1 `rewards.ts`: daily-cap sum, grant row and `creditTx` in one transaction, no Puckstack requirement, level-up from ledger
- [x] 3.2 `/api/rewards`: every non-exited member except the caller, level from XP
- [x] 3.3 `wayfinder-rewards.ts`: claim + settle + credit in one transaction; delete `settleUnclaimedRewards`
- [x] 3.4 `wayfinder-backfill.ts`: welcome rows, then pay every unclaimed watch of non-exited members; report stuck claims
- [x] 3.5 `membership-exit.ts`: exit event and zero balances in one transaction; drop Offcoin deletion and the cache wipe
- [x] 3.6 `participation.ts`: source `xp`, legacy `offcoin_xp` label
- [x] 3.7 Move `rewards.db.spec`, `wayfinder-rewards.db.spec`, `wayfinder-backfill.db.spec`, `membership-exit.spec` to ledger assertions without the SDK mock

## 4. Readers

- [x] 4.1 `app.d.ts`, `hooks.server.ts`: `eco`/`xp` on `locals.user`, no `offcoin*`; call `retryPromotionIfDue`
- [x] 4.2 `membership.ts`: `getLevel(user.xp)`; update `membership.spec`
- [x] 4.3 Client `AuthUser.level`; `(app)/+layout.server.ts` and `onboarding/+page.server.ts` send it; layout sends `balances`
- [x] 4.4 `TopBar.svelte`, Home card, `(app)/+layout.svelte`: read layout balances; delete `offcoin.svelte.ts`; `invalidateAll()` after a paid video in `wayfinder.svelte.ts`; Offcoin wording in `/api/wayfinder/watched`
- [x] 4.5 `/api/admin/members` and `Members.svelte`: ledger figures, plain wording
- [x] 4.6 `members/[id]/+page.server.ts`: points for everyone via `toBalances`
- [x] 4.7 Copy: `policy.ts`, `RewardsGrant.svelte`, `group-grants.ts` comment, `sort.ts` comment

## 5. Deletions and replacements

- [x] 5.1 Delete the Offcoin webhook, `/api/offcoin/connect`, `/api/offcoin/member`, `/api/admin/level-sync`, `offcoin-snapshot.ts`, `level-sync.ts` and their specs
- [x] 5.2 Delete `/api/public/members` and its spec; drop `MEMBERS_API_KEY` from `.env.example`
- [x] 5.3 Add `/api/admin/promotion-sweep` with a spec
- [x] 5.4 Search: no `offcoin*` cache reads outside the importer

## 6. Importer

- [x] 6.1 `src/lib/server/import/identity.ts` with a table-driven spec
- [x] 6.2 `src/lib/server/import/offcoin.ts`: import, corrections, cache rebuild, verification, report, exports
- [x] 6.3 Spec with a small fixture Offcoin database, including a member whose sums disagree, an exited member with points, an unmatched member with points, a second run, and a dry run
- [x] 6.4 `scripts/import-offcoin.ts` CLI; run it against the local Offcoin copy into a scratch database (dry run and real)

## 7. Verify

- [x] 7.1 `pnpm check`, `pnpm test:unit`, eslint and prettier on changed files
- [ ] 7.2 Click through header, Home, profile, Members list and rewards locally with seeded data
