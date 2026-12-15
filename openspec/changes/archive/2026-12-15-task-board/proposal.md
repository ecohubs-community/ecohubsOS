## Why

EcoHubs' task board lives in Puckstack, and Puckstack and Offcoin are being cut out of ecohubsOS. The local ledger (PR 2, `feat/ledger`) gives ECO and XP a home; this change puts the board itself on top of it, as one page at `/tasks`, so members find, take, finish and review work inside ecohubsOS. It also fixes Puckstack behaviour that never matched its labels: rejection was a dead end, the creator could approve their own task, deadlines and multipliers were silently overwritten, and descriptions were stored as unsanitised HTML.

This PR must not merge before cutover. A merge to `main` deploys within a minute; the board goes live on cutover night together with the ledger, after `0008_tasks.sql` is applied and the Puckstack import (PR 4, stacked on this branch) has run.

## What Changes

- New tables in `drizzle/0008_tasks.sql`: `task_groups`, `tasks`, `task_dependencies`, `task_proofs`, `task_reviews`, `task_events`, `task_comments`, also in the test fixture's DDL and `FIXTURE_TABLES`. `tasks` and `task_groups` carry `legacy_puckstack_id` for the importer.
- `$lib/server/tasks/*`: the lifecycle service. Every transition is one `UPDATE … WHERE id = ? AND state = ?` inside a synchronous transaction with its `task_events` row and any ledger write, so two people taking the same task, or an approval racing a cancel, cannot both succeed.
- `$lib/tasks/actions.ts`: `availableActions(task, viewer)`, isomorphic, the single source of what each viewer may do. Pages draw buttons from it; every API route refuses what it does not list.
- Payouts at approval: base × 1.25 when `bonus_earned`, minus 10% of base when `went_overdue`, rounded once; XP from that ECO only, so the boosts PR 8 adds can never create XP. The finishing bonus of a task with steps (10% of the steps' base ECO, fixed at creation) is split by what each step pays and paid when the last step is settled.
- Deadlines materialise on read (`materialiseTaskDeadlines`), no scheduler: overdue at the due date, automatic release 48 hours later with a 10% ECO penalty, a takeover completing after 24 hours without an answer. A pending takeover holds off the release.
- Rules from the plan and the design: at most 3 tasks in progress per person; "Who can work on it" (Everyone, Some experience, Experienced Member, A steward, An admin); taking over needs Level 1 (trial members see the task under Running late with no button); reviewing needs Level 2 or Steward and is never the creator or the assignee; adding steps needs Level 2 or Steward; giving a task back before it is late costs nothing.
- Five capabilities in `policy.ts` (`task.view`, `task.take`, `task.create`, `task.review`, `task.manage`) and the level names (Newcomer, Contributor, Experienced, Established, Long-standing) for the header pill and the selects.
- API: `GET/POST /api/tasks`, `GET/PATCH /api/tasks/[id]`, one `POST` per action under `/api/tasks/[id]/`, proof image upload `POST /api/tasks/[id]/images` and serving `GET /api/tasks/[id]/images/[file]`, reusing PR 0's `checkImage` and storage module.
- Three pages: `/tasks` (tabs For you, Mine, To review, Done; Running late and Someone is on it under For you; the This month panel), `/tasks/[id]` (one `ActionBox` component for every case the design draws), `/tasks/new` and `/tasks/[id]/edit` (Select.svelte and `sizes.ts`, steps with "Starts after").
- To-do kinds on Home, a `tasks` count in the sidebar, Discord posts for new and finished tasks. Every Discord post now sends `allowed_mentions: {parse: []}`.
- `/tasks/legacy/[puckstackId]` redirects old Puckstack task and quest links.
- The sidebar's Tasks entry and Home's "Find a task" link point at `/tasks` instead of Puckstack.
- Membership exit releases any task the member holds, without penalty.
- Participation source `task`, recorded when someone takes a task or sends in work.

## Left out on purpose

What the plan or the design shows that this change does not build, and why:

- **Boost a task and Thank someone** (Boost buttons in the action box, "+50 boosted" on cards, the Thanks strip on Home, the thanks form, refunds on cancel): PR 8, after cutover, with `0009_boost_thanks.sql`. The payout function already takes a list of boosts so they slot in without touching XP.
- **Steward Hide on a thank-you**: belongs to thanks, PR 8.
- **Puckstack task import** and copying the four proof images from MinIO: PR 4, stacked on this branch.
- **Removing the Puckstack onboarding step** (`puckstack-signup`): the freeze session asked for it to ship on cutover night, in PR 3 "or its own small PR". It is left to its own small PR so this one stays the board; see the PR description.
- **XP sort in the member directory**: belongs to the directory work.
- **Changing a task's steps after posting** (adding, removing, re-linking steps of a posted task): the edit page edits one task or step's fields. The plan's edit route is for "an open, untaken task"; restructuring a live chain is a later need.
- **More than one review per task**: `reviews_required` is stored (always 1) so it can grow later, as decision 4 says.

## Capabilities

### New Capabilities

- `task-lifecycle`: states, transitions, who may do what (`availableActions`), steps and dependencies, deadlines materialised on read, takeover and hand-over, limits, editing, cancelling and the exit release.
- `task-payouts`: what an approved task pays, penalties, the finishing bonus split, idempotency against the ledger.
- `task-proofs`: sending in work, proof images (upload checks, storage keys, serving) and reviews.
- `task-pages`: the list, the task page with its action box, the create and edit form, the legacy redirect.
- `task-notifications`: to-do kinds, the sidebar count, Discord posts and their mention safety.

### Modified Capabilities

None. Sizes (`task-sizes`) and the ledger (`ledger`) are used as they are; the exit's new step (releasing held tasks) is a `task-lifecycle` requirement.

## Impact

- Schema: `drizzle/0008_tasks.sql`, `schema.ts`, fixture DDL and `FIXTURE_TABLES`.
- Server: new `$lib/server/tasks/` (service, materialise, queries, discord posts), `policy.ts`, `discord.ts` (`allowed_mentions`), `membership-exit.ts`, `participation.ts`, `rateLimit.ts`.
- Isomorphic: `$lib/tasks/actions.ts`, `$lib/tasks/payout.ts`, `$lib/tasks/words.ts` (everyday labels), `$lib/todo.ts`, `$lib/nav.ts`, level names in `policy.ts`.
- Routes: `/api/tasks/**`, `(app)/tasks/**`, `tasks/legacy/[puckstackId]`, Home load.
- Client: `ActionBox.svelte`, task list and form components under `$lib/apps/tasks/`, a Markdown field with a toolbar, `badges.svelte.ts`, `Sidebar.svelte`, `TopBar.svelte` (level name), Home.
- Deploy: `BODY_SIZE_LIMIT=3M` set through Plesk before the deploy (proof images up to 1 MB; adapter-node refuses bodies over 512 KB otherwise).
