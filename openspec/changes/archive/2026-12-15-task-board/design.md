## Context

The plan ("Moving tasks from Puckstack into ecohubsOS", 13–14 Dec 2026) and the design canvas (ten frames, the action box in 15 cases) are the sources; both are binding, including the plan's "Settled after the design" list. This branch stacks on `feat/ledger` (PR 2), which already merged `main` with PR 1 (`Select.svelte`, `$lib/tasks/sizes.ts`, OpenSpec) and PR 0 (`$lib/server/storage.ts`, `$lib/server/image-check.ts`, `$lib/utils/scale-image.ts`).

What exists and is reused as it is:

- `$lib/server/ledger.ts`: `creditTx`, `debitTx`, `promoteAfterCredit`. Sources are unique per (kind, source_type, source_id, user), so a repeated event cannot pay twice.
- `$lib/policy.ts`: roles from Authentik groups, `can()` by role and status only, `xpFromEco`. Level never decides a `can()`; level rules live in `availableActions`.
- `$lib/server/membership.ts`: `getMemberContext` (level from `user.xp`), `requireCapability`.
- `$lib/server/pages.ts` `guardPage` and `$lib/nav.ts` for pages; `badges.svelte.ts` and `Sidebar.svelte` for counts; `$lib/todo.ts` and Home for to-dos.
- `checkImage`, `storage.put/get/exists`, `scaleImage` (avatar upload pattern), `MarkdownView.svelte` (marked + DOMPurify, for its styles).

Puckstack (read only) was read for behaviour people rely on: its scheduler lets a pending takeover win over auto-release, keeps the reduced reward through a takeover, and gives a rescued task no early bonus. Those are kept.

## Goals / Non-Goals

**Goals:** the board members use on cutover night, with every rule from the plan enforced on the server and explained by the same function on the page; no scheduler; no double payouts; room for boosts.

**Non-Goals:** boosts and thanks (PR 8), the Puckstack import (PR 4), permissions and awards, restructuring a posted task's steps, more than one review.

## Decisions

### D1. Schema (`drizzle/0008_tasks.sql`)

Text ids (UUID), integer timestamps (`mode: 'timestamp'`), booleans as integers, the repo's migration style (header with `-bail`, `BEGIN TRANSACTION`, `IF NOT EXISTS`, inspect queries, not in `_journal.json`). Re-runnable because it only creates tables and indexes.

- `task_groups`: id, title, bonus_eco, created_by → user (SET NULL), created_at, archived_at, legacy_puckstack_id UNIQUE.
- `tasks`: id, group_id → task_groups (CASCADE), step_index, title, description_md, deliverable, size, reward_eco, who_can_take (default 'everyone'), state (default 'open'), creator_id → user (SET NULL), assignee_id → user (SET NULL), taken_at, due_at, bonus_earned (0), went_overdue (0), legacy_creator_name, legacy_assignee_name, reviews_required (1), takeover_requested_by → user (SET NULL), takeover_requested_at, submitted_at, completed_at, archived_at, created_at, updated_at, legacy_puckstack_id UNIQUE. Indexes: (state), (assignee_id, state), (group_id, step_index).
- `task_dependencies`: task_id, depends_on_task_id (both → tasks CASCADE), PRIMARY KEY (task_id, depends_on_task_id).
- `task_proofs`: id, task_id (CASCADE), submitted_by → user (SET NULL), body_md, links (JSON text), images (JSON text of file names; the key is always `tasks/<task_id>/<name>`, so the importer in PR 4 writes names too), created_at. Index (task_id, created_at).
- `task_reviews`: id, task_id (CASCADE), proof_id → task_proofs (CASCADE), reviewer_id → user (SET NULL), decision ('approve' | 'changes'), note, created_at; UNIQUE (proof_id, reviewer_id).
- `task_events`: id, task_id (CASCADE), action, actor_id → user (SET NULL), metadata (JSON text), created_at. Index (task_id, created_at).
- `task_comments`: id, task_id (CASCADE), user_id → user (SET NULL), body_md, created_at.

State and kind columns are TypeScript unions, not CHECKs, as `ledger_entries.kind` is. `user` ON DELETE SET NULL everywhere so the history survives a deleted account. `task_groups.legacy_puckstack_id` is an addition to the plan's table: quest URLs redirect to the quest's step 1, and the importer needs somewhere to keep the quest id.

### D2. Module layout

- `$lib/tasks/actions.ts` (isomorphic): types `TaskState`, `WhoCanTake`, `TaskForActions` (the fields rules need, plus `waiting`), `Viewer` (id, groups, status, level, inProgress), `availableActions(task, viewer)` → `{ actions: Set<TaskAction>, blocked: 'waiting' | 'level' | 'role' | 'full' | 'trial_late' | null }`. No clock: deadlines are materialised before anything reads a task, plus `canTakeByAudience`, `canReview`.
- `$lib/tasks/payout.ts` (isomorphic): `taskPayout({ base, bonusEarned, wentOverdue, boosts = [] })` → `{ eco, xp, boostEco }`, `penaltyFor(base)`, `groupBonusFor(bases)`, `bonusShares(bonus, bases)` (largest remainder). The create form's What it pays panel calls the same functions the server pays with.
- `$lib/tasks/words.ts` (isomorphic): everyday state labels, tag colours, "days left" / "N days overdue", who-can-take labels and lines.
- `$lib/tasks/validation.ts` (isomorphic): field limits and `validateTaskInput`, `validateGroupInput`, `validateProofInput`, used by the form for messages and by the server for enforcement.
- `$lib/server/tasks/service.ts`: one function per action. Each loads the task, the viewer and the counts it needs, calls `availableActions`, then runs one `db.transaction` with the conditional update, the event, ledger writes and group settlement. Promotion and Discord happen after commit.
- `$lib/server/tasks/materialise.ts`: `materialiseTaskDeadlines(now)`.
- `$lib/server/tasks/queries.ts`: list cards, task detail, viewer context (`inProgress` count), to-dos, leaderboard, who-can-take counts.
- `$lib/server/tasks/discord.ts`: message text and posting.
- `$lib/server/tasks/http.ts`: maps service errors (`TaskError` with status 400/403/404/409 and a member-facing message) to SvelteKit `error()`.

Cancel (creator or steward) clears the assignee and any takeover request without penalty; work already sent in stays in the history. The service functions take `now` for tests. Routes stay thin: parse, `requireCapability('task.view' | …)`, call the service, return JSON.

### D3. Transitions as conditional updates

`transition(tx, taskId, from: TaskState[], set, extraWhere?)` runs `UPDATE tasks SET … WHERE id = ? AND state IN (…) [AND assignee_id = ?] RETURNING *`; no row → `TaskError(409, 'Someone else just changed this task. Reload to see where it stands.')`. better-sqlite3 transactions are synchronous, so the check-then-update within one transaction is not interleaved by another request in the same process; the WHERE condition still guards against a second process or an earlier stale read. The 3-task limit is counted inside the same transaction before the take.

### D4. Who may do what (the rules `availableActions` encodes)

Viewer flags: `active` (status), role, level, `inProgress` (taken + overdue + changes_requested held), `isAssignee`, `isCreator`.

| Action                   | When                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| take                     | state open, not waiting, no assignee, `task.take`, audience allows, inProgress < 3                       |
| submit                   | assignee, state taken / overdue / changes_requested                                                      |
| give_back                | assignee, state taken / overdue / changes_requested, no pending takeover                                 |
| request_takeover         | state overdue, no pending request, not assignee, level ≥ 1, `task.take`, audience allows, inProgress < 3 |
| keep, hand_over          | assignee, state overdue, a takeover is pending                                                           |
| approve, request_changes | state in_review, `task.review`, (level ≥ 2 or Steward/Admin), not creator, not assignee                  |
| approve_anyway           | state in_review / changes_requested, `task.manage`, not creator, not assignee                            |
| release                  | `task.manage`, state taken / overdue / changes_requested                                                 |
| cancel                   | (creator, state open, no assignee) or (`task.manage`, state not done / cancelled / archived)             |
| reopen                   | `task.manage`, state cancelled                                                                           |
| archive                  | `task.manage`, state done / cancelled                                                                    |
| edit                     | (creator, state open, no assignee) or (`task.manage`, state not done / cancelled / archived)             |
| comment                  | `task.view`                                                                                              |

Approve anyway writes the steward's review row with `ON CONFLICT (proof_id, reviewer_id) DO UPDATE`, so a steward who asked for changes on a proof can still override on it. Reviewing excludes the creator and the assignee even for a steward's override: the rule exists so two people cannot pay each other, and stewards are covered by asking another steward. `in_review` does not count toward the 3: the person has finished their part, and counting it would punish slow reviews.

### D5. Payout and flags

`bonus_earned` is set at submit when it is the assignee's first proof since they took it, `now ≤ due_at`, and `went_overdue = 0`. "First since they took it" is `submitted_at IS NULL`: take, takeover, hand-over, release and give back set `submitted_at` and `bonus_earned` back to null/false; submit sets `submitted_at` only when it is null. Kept on changes requested.

`went_overdue` set by materialise; kept through keep, takeover and hand-over (Puckstack kept the reduced reward through a takeover, and the design's "Can I take over?" box shows the reduced +90); cleared when the task goes back to the list (give back, release, auto-release, reopen). Rejected alternative: clear on takeover — the box would promise 90 and pay 100.

Rounding: one `Math.round` on the ECO, then `xpFromEco`. Penalty `Math.round(base × 0.1)`. Group bonus `Math.round(sum(bases) × 0.1)`; shares by largest remainder over all steps' bases (ties by step order), paid for done steps only, aggregated per person, source `{ type: 'task_group', id }`. A step counts as done when its state is `done`, or `archived` with `completed_at` set. Settlement (`settleGroupTx`) runs inside the transaction of every approval, approve anyway and cancel of a step; a group that is not fully settled pays nothing. If a cancelled step is reopened after the bonus was paid and someone new finishes it, the next settlement pays that person their share and the earlier credits are duplicates (no-ops). Payout source `{ type: 'task_event', id: <approved event id> }`, penalty source the releasing event.

### D6. Deadlines on read

`materialiseTaskDeadlines(now)` selects candidates with one query each (`state IN ('taken','changes_requested') AND due_at <= now`; `state = 'overdue' AND takeover_requested_at <= now − 24h`; `state = 'overdue' AND takeover_requested_by IS NULL AND due_at <= now − 48h`) and applies each with its own transaction and conditional update, in that order, so a takeover that completed is not then released. A task marked overdue in one pass can be released in the same pass if it is already 48 hours late. A takeover whose requester is no longer active is dropped (request cleared, `takeover_dropped` event) rather than completed; the 48-hour release then applies as usual. A failure on one task is logged and does not stop the others or the page. It is synchronous and cheap at EcoHubs' size (27 tasks).

### D7. API and pages

Pages load through `queries.ts` on the server (as `/members` does) after `materialiseTaskDeadlines`; actions go through `POST /api/tasks/[id]/<action>` with `fetch`, then `invalidateAll()`. `GET /api/tasks` returns the viewer's cards and `attention` (their to-do count); `GET /api/tasks?only=attention` returns just the count, which is what the badge store calls on every page change. Every action route: `requireCapability('task.view')`, then the service, which applies `availableActions`; the capability for the action itself is part of `availableActions` (so a 403 carries the right message). Create: `requireCapability('task.create')` and `TASK_CREATE_RATE_LIMIT` (10 per hour). Comments: 30 per hour. Image uploads: 30 per hour, so an assignee cannot fill the bucket.

Components live in `$lib/apps/tasks/` (`TaskList.svelte`, `TaskCard.svelte`, `GroupCard.svelte`, `ActionBox.svelte`, `SubmitWork.svelte`, `TaskForm.svelte`, `StepCard.svelte`, `MonthBoard.svelte`) with route files under `src/routes/(app)/tasks/`. `ActionBox` takes a precomputed `situation` (from `$lib/tasks/situation.ts`, isomorphic) so its 15 cases are a table, as on the canvas, and are unit-testable without a browser.

A new `$lib/components/MarkdownField.svelte` (textarea with Bold, List, Link buttons that wrap the selection) serves the form; the Votes editor is left alone.

### D8. Proof images

One image per request, so each photo shows its own progress, as the design draws. Server policy `{ types: ['webp','jpeg'], maxBytes: 1 MiB, maxSide: 1600 }` via `checkImage`. The browser uses `scaleImage` (given an optional quality, 0.8 here) and retries at 1280 px if a result is still over 1 MiB. File names `<16 hex>.webp|jpg`; submit checks each name against the regex and `storage.exists('tasks/<id>/<name>')`. Uploaded-but-never-sent files are unreachable (serving needs a proof row) and are left in the bucket; they are a few hundred KB each.

**Body size.** adapter-node refuses bodies over 512 KB before any route runs. Chosen: set `BODY_SIZE_LIMIT=3M` on the server (one 1 MB image plus multipart overhead, and it also covers the avatar route's existing 2 MB limit). Rejected: keeping uploads under 512 KB on the client, which would make the server's 1 MB rule unreachable and lower photo quality. The deploy step goes in the PR description:

```
echo -n 3M | plesk ext nodejs --set-env -domain os.ecohubs.community -name BODY_SIZE_LIMIT
```

### D9. To-dos, count, Discord

`taskTodos(items)` in `$lib/todo.ts` turns server-computed task situations into `Todo`s (new kinds `task_review`, `task_changes`, `task_takeover`, `task_overdue`). Home's `+page.server.ts` runs materialise and returns them; `badges.svelte.ts` gets a `tasks` key from `GET /api/tasks` (`attention`), shown dark in the sidebar like Votes. Discord: `sendDiscordMessage` gains `allowed_mentions: { parse: [] }` for every message; task posts go to the news channel like grants and votes do. Rejected: a separate `DISCORD_TASKS_CHANNEL_ID`, a knob nobody has asked for that would add a deploy step.

### D10. Text and safety

Descriptions, proofs, notes and comments are Markdown. The task page is rendered on the server, where DOMPurify can't run (it needs a DOM, and opening a task by its link failed with a 500), so `renderMarkdown` in `$lib/markdown.ts` makes the HTML safe by construction: raw HTML is shown as text, links keep only http(s), mailto and same-site paths, and images show their alt text. `MarkdownView` takes that HTML (`safeHtml`) and keeps its styles; the Votes app still uses its DOMPurify path. Rejected: adding jsdom to sanitise on the server (heavy), and rendering descriptions only in the browser (blank until hydration). Titles are plain text. Cards show the description's first non-empty line with Markdown marks stripped (`firstLine` in `words.ts`), as text, never as HTML.

Dates follow the rest of the OS (`formatDay` in `$lib/members.ts`): formatted in UTC, so server and browser render the same text. Deadlines less than two days away read in hours ("in 20 hours"), so the time zone matters less where it matters most. The This month board counts the UTC calendar month.

### D11. Testing

Rules are pure and table-tested (`actions`, `payout`, `situation`, `validation`). The service, materialise and queries run against `createTestDb()` with the new tables, asserting on task rows, events and ledger rows. Routes run with the fixture and `createMemoryStorage()` (the avatar route specs' pattern), with `locals` built by hand. Components run in real Chromium (`*.svelte.spec.ts`). The Playwright flow (`e2e/tasks.test.ts`) cannot log in through Authentik, so it runs against a dev server started with a scratch database: a setup script (`scripts/e2e-tasks-setup.ts`) builds the schema from `drizzle/*.sql` plus the fixture DDL, seeds a Level 2 poster, a taker and a steward reviewer with sessions, and writes signed `better-auth.session_token` cookies (HMAC with a test secret) for Playwright's storage states. It is opt-in (`E2E_TASKS=1`), so the default `playwright.config.ts` run is unchanged.

### D12. Copy that waits for PR 8

The design's line under the tabs says "You can give ECO to others"; until boost and thanks exist that is untrue, so it reads "Every task pays ECO and XP. XP raises your level." and PR 8 restores the clause. The same goes for the done box's Say thanks and every Boost control: left out, not drawn disabled. Proof links render as `rel="noopener noreferrer nofollow ugc"`.

## Risks / Trade-offs

- [Two processes applying the same deadline] → every materialised change is a conditional update and every ledger write has a unique source; a duplicate is a no-op.
- [Materialise on every list load costs queries] → three indexed candidate queries; nothing happens when nothing is due.
- [Long-lived branch beside main] → stacked on `feat/ledger`; rebase after each merge to main.
- [`BODY_SIZE_LIMIT` forgotten on cutover night] → uploads over 512 KB fail with 413; the client shows "That photo is too large" and the step is in the PR's deploy list.
- [Orphaned uploads] → small, unreachable; a cleanup can list `tasks/<id>/` against proofs later.

## Migration Plan

Cutover night, after `0007_ledger.sql`: `sqlite3 -bail local.db < drizzle/0008_tasks.sql`, set `BODY_SIZE_LIMIT`, run the Puckstack importer (PR 4), then merge PR 2 and this PR. Rollback before members use `/tasks`: restore the backup and revert the merge.

## Open Questions

None blocking. The onboarding Puckstack step is left to its own small PR (see the proposal).
