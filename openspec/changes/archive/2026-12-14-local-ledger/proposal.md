## Why

Every ECO and XP balance in ecohubsOS lives in Offcoin today: steward grants, Wayfinder video payouts, the header pill, the Members list, profiles and the automatic trial → Member promotion all read or write it, addressed through a Puckstack user id. The task board is moving into ecohubsOS and Offcoin is being dropped, so balances need a home in ecohubsOS first. The task board (PR 3) builds on this ledger.

This PR must not merge before cutover. A merge to `main` deploys within a minute, and the ledger must not go live before the Offcoin history has been imported.

## What Changes

- New `ledger_entries` table (append-only, one row per ECO/XP change, unique per causing event) and `user.eco` / `user.xp` cache columns, in `drizzle/0007_ledger.sql`.
- New `$lib/server/ledger.ts`, the only place ECO and XP change at runtime: `credit`, `debit` (zero floor), `spend` (refuses past the balance), `zeroBalances`, `balances`, with idempotent sources. Every write is one synchronous better-sqlite3 transaction that also updates the cache.
- Trial → Member promotion runs after every XP credit commits, with a throttled retry in `hooks.server.ts` for a promotion that failed. Reason text becomes "Reached Level N".
- Level comes from `getLevel(user.xp)` everywhere: `getMemberContext`, the layout, the header, Home, Members list, profiles, the rewards recipient list.
- Grants and Wayfinder rewards write to the ledger. Members without a Puckstack id are now paid and can receive grants.
- Membership exit zeroes ECO and XP with one adjustment entry instead of deleting the Offcoin member.
- **BREAKING** (for anything outside the OS): `/api/public/members` and `MEMBERS_API_KEY` are deleted; the website stopped calling it in December 2026.
- Offcoin code that only fed the cache or promoted on Offcoin levels is deleted now rather than in the cleanup PR: the Offcoin webhook, `/api/offcoin/connect`, `/api/offcoin/member`, `/api/admin/level-sync`, `offcoin-snapshot.ts`, `level-sync.ts` and the `offcoin.svelte.ts` store. A ledger-based promotion sweep replaces the level sync.
- The profile page (`/members/[id]`) shows points for everyone; the "hidden without an Offcoin link" rule goes.
- New `scripts/import-offcoin.ts` with an identity resolver PR 4 reuses: imports both Offcoin ledgers, corrects differences with one adjustment row per member, rebuilds the cache from ledger sums, verifies it, `--dry-run`, and prints a report.
- The specs that mocked `@offcoin/sdk` move to the fixture database.

## Capabilities

### New Capabilities

- `ledger`: how ECO and XP change — credits, debits, spends, idempotency, the cache, levels, promotion after XP, and the callers that write (grants, videos, exit).
- `member-balances`: how balances and levels are read and shown — the policy context, the layout, header, Home, Members list, profiles and the rewards recipient list.
- `offcoin-import`: the one-off importer from an Offcoin database copy, its identity resolver, report and verification.

### Modified Capabilities

None; `openspec/specs/` is empty in this repo.

## Impact

- Schema: `drizzle/0007_ledger.sql`, `schema.ts`, the test fixture's DDL and `FIXTURE_TABLES`.
- Server: `ledger.ts` (new), `rewards.ts`, `wayfinder-rewards.ts`, `wayfinder-backfill.ts`, `promotion.ts`, `membership.ts`, `membership-exit.ts`, `participation.ts`, `hooks.server.ts`, `app.d.ts`, `/api/rewards`, `/api/admin/members`, `/api/admin/promotion-sweep` (new), `(app)/+layout.server.ts`, `onboarding/+page.server.ts`, `members/[id]/+page.server.ts`.
- Client: `auth.svelte.ts`, `TopBar.svelte`, Home, `Members.svelte`, `policy.ts` copy, `RewardsGrant.svelte` copy.
- Deleted: the Offcoin routes and modules listed above, `/api/public/members`.
- Kept for the cleanup PR (PR 6): `offcoin.ts`, the `@offcoin/sdk` dependency, the Discord alias mirror, the exit's Offcoin fallback for the Discord id, Puckstack onboarding and activity, and the `offcoin_*` columns.
- Deploy: draft PR, merged on cutover night after `0007` is applied and the import has run.
