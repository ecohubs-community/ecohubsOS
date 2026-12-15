## Context

Plan: "Moving tasks from Puckstack into ecohubsOS", sections Data migration (production counts of 14 Dec: 27 tasks, 3 quests, 15 comments, 2 quest comments, 113 history rows, 4 proofs with images), Identity, Puckstack → tasks, and the cutover runbook (step 6: Offcoin import, then this one, before the merge).

Sources read:

- Puckstack `src/lib/server/db/schema.ts` and the production schema (migrations up to `0010`, which production's `2dccaf3` includes). History metadata is written as `JSON.stringify(...)` into a drizzle `json` column, so it is stored double-encoded: a JSON string containing JSON. Timestamps are Unix seconds, as in ecohubsOS.
- Puckstack stores task descriptions as unsanitized HTML from its editor (`descriptionMd` despite the name), titles and summaries as raw text at creation and entity-escaped text after an edit (`sanitizeText`), comments and edited deliverables through `sanitizeMarkdown` (HTML allowed), proof descriptions and dispute reasons as entity-escaped text.
- Proof images: `processProofImage` re-encodes every upload with sharp to WebP, at most 1280 px, quality 75 (sharp drops metadata by default). The key is `proof/<workspace id>/<task id>/<uuid>-proof.webp` in Puckstack's bucket; the history row stores `${S3_PUBLIC_URL}/<key>`.
- #26 (`feat/tasks`): tables in `drizzle/0008_tasks.sql`; `historyText` in `src/lib/server/tasks/queries.ts` names the event actions the page shows (and already knows `imported`); `PROOF_IMAGE_POLICY`, `TASK_ID` and `proofImageKey` in `src/lib/server/tasks/images.ts`; `renderMarkdown` in `src/lib/markdown.ts` shows raw HTML as text, keeps http(s)/mailto/same-site links, shows images as alt text. `submit` sets `bonus_earned` from scratch on an assignee's first proof.
- #25 (`feat/ledger`): `createResolver` in `src/lib/server/import/identity.ts` (pure, Node-runnable), and the Offcoin importer's shape: core in `src/lib/server/import/`, thin CLI in `scripts/`, one transaction rolled back on dry run or a problem.

No copy of production's Puckstack database exists on this Mac (only dev databases with seed data), so the specs build a fixture with Puckstack's real DDL.

## Goals / Non-Goals

**Goals:** every EcoHubs Puckstack task, quest, comment, history row and proof lands on the board in the right state, links keep working, members keep their names on their work, the run is repeatable for rehearsals, and it never touches points.

**Non-Goals:** importing other workspaces, votes, approvals as reviews, notifications, achievements; changing user identities; paying or settling anything.

## Decisions

### D1. Plain Node, sharing code by relative `.ts` imports

The script runs as `node --experimental-strip-types scripts/import-puckstack.ts` (Node 22 on the server, 24 locally), like the Offcoin and avatar scripts, so nothing it loads may use `$lib`. It imports `identity.ts`, `image-check.ts`, `s3-storage.ts` and `tasks/images.ts` by relative path. `images.ts` imported `$lib/tasks/validation` for `IMAGE_NAME`; the regex moves to `src/lib/tasks/types.ts` (already import-free, documented as such) and `validation.ts` re-exports it, so the upload route, the serving route and the importer apply literally the same checks.

Alternative: a module-resolution hook mapping `$lib` to `src/lib`. Rejected: one more mechanism for one script; the repo's convention is import-free modules.

### D2. Puckstack ids become ecohubsOS ids

A task's id is its Puckstack id (UUIDs match `TASK_ID`); a group's is its quest id; comments, events and proofs reuse their source row ids (a dispute comment its dispute id, the `imported` event `imported-<task id>`). Every insert is `ON CONFLICT DO NOTHING` and counted as inserted or already present. That makes the run idempotent row by row, needs no lookup table, and keeps an edited task untouched on a second run. `legacy_puckstack_id` is still filled, because the redirect and the board read it. Before inserting, the importer looks up existing tasks by `legacy_puckstack_id` and, if one was imported under another id, attaches children to that id.

A source id that does not match `TASK_ID` is a problem (production ids are all `crypto.randomUUID()`).

Alternative: fresh ids plus a mapping. Rejected: a second run would need the mapping to find its own rows.

### D3. State mapping and derived fields

Per the plan's table (spec "States mapped"). Derivations:

- _Latest take_: the newest history row with action `taken`, `takeover_completed` or `handed_over`; `taken_at` is its time, or the task's `updated_at` when the history has none.
- _Newest deadline_: the `task_deadlines` row with the largest `created_at`. Puckstack deletes deadline rows when a task goes back to the list, so the newest one belongs to the current holder.
- `went_overdue`: state `overdue`, or a `deadline_missed` row after the latest take, for held and done tasks.
- `bonus_earned`: `in_review`, `changes_requested` or `done`, a proof since the latest take, `reward_eco_current > reward_eco`, and not `went_overdue`. Puckstack writes the multiplier into `reward_eco_current` at the take (×1.25–1.75 with a deadline, ×1.25 without), its scheduler drops it back to the base when the bonus phase ends (at a deadline whose multiplier is above 1, or 3 days after a take without a deadline) but only while the task is `taken`, and approval pays `reward_eco_current`. So once proof is in, a multiplier still there is the bonus Puckstack would have paid. Rejected: the newest deadline's multiplier plus an arrival check (the first draft), which missed the 3-day bonus of a take without a deadline and so docked 25% from work in review at cutover. A `taken` task stays clear: the board's `submit` sets the flag on the first proof (`first ? onTime : …`), and a set flag before any proof would show "+25% earned" on work nobody has sent. The board's bonus is a flat 25% whatever Puckstack's multiplier was.
- `changes_requested` gets `due_at` = import time + `daysToFinish` (7): Puckstack's deadline would be in the past and the board would release the task with a penalty 48 hours later. So does a `taken` task whose newest deadline is not after its latest take, or that has none: Puckstack's scheduler skips a deadline that predates the take (quest deadlines are set when the quest is made, long before a gated step unlocks) and never makes a task without one overdue, so `taken_at + 7` (the first draft) or the stale deadline would have the board mark it overdue at once and release it with a penalty two days later. The 7 is read from `POLICY.tasks.daysToFinish` through the CLI (policy.ts is import-free) and passed in, so it cannot drift.
- _Step order_: a stable topological sort over the quest's dependencies, ready steps taken by `sequence`, `created_at`, then `rowid`. Found in rehearsal: the older copy's quests have no `sequence` and all steps share one creation second, so sorting by id put "Write Newsletter Content" before the "Research Topic" it waits for. The board's "starts after" only points back, so a link that would still point forward (only possible with a loop) is dropped with a warning.
- `who_can_take`: `level_required` null or 0 → everyone, 1 → some experience, 2 or more → experienced; anything set is listed in the report.
- Held tasks keep `takeover_requested_by` / `_at` when the requester resolves. A request older than 24 hours is resolved by the board's next materialise (transfer, with the old assignee's penalty), as Puckstack's scheduler would have done; the check-by-hand list names it.
- A `taken`, `overdue` or `changes_requested` task whose assignee does not resolve is a problem: the board's actions need an assignee, and materialise would release it with a penalty on nobody. `in_review` with a NULL assignee is supported by #26 and only listed.
- `completed_at`: the latest `approved` row, or `dispute_resolved` with outcome `approve_task` (Puckstack's other way to approve), falling back to `updated_at`: the Done list sorts `completed_at DESC`, where a NULL would sink the task.

Approved → `done`, not `archived`. Decision 16 in the plan says "import finished ones as archived"; the later, more specific mapping table says `approved → done`, and the brief for this PR names the table. `done` keeps finished work on the board's Done view and member records; archived tasks are hidden.

### D4. Text conversion

`puckstack-markdown.ts`:

- `toMarkdown(text)`: empty → `''`. Contains an HTML tag (`/<\/?[a-z][^>]*>/i`) → turndown (ATX headings, fenced code, `-` bullets) with `script`, `style`, `iframe`, `object`, `embed`, `form`, `input`, `button`, `select`, `textarea`, `noscript`, `template`, `svg`, `math` removed, a link rule that keeps `[text](url)` only for http(s)/mailto and otherwise the text alone, and an image rule that keeps an http(s) image as a link to it (the renderer would show only the alt text) and drops any other. Otherwise → entities decoded (`&amp;` `&lt;` `&gt;` `&quot;` `&#39;` `&#x27;` `&nbsp;` and numeric references), kept as written, so a plain comment keeps its line breaks and any Markdown its author typed.
- Plain fields (summary, proof text, dispute reason) → `plainToMarkdown`: entities decoded, kept as written; titles and names → `toPlainText`: the same with whitespace collapsed. Neither strips tags: Puckstack stores these raw on create and escapes them (tags removed by `sanitizeText`) on edit, and shows them as text, so a raw `<Tab>` in a title was shown as written. Rejected: tag stripping (the first draft), which turned "Fix <head> meta tags" into "Fix meta tags".
- Field limits: a title, description or deliverable outside `LIMITS` in `$lib/tasks/validation` is imported unchanged with a warning, because the edit form refuses it until fixed. The numbers are copied into `BOARD_LIMITS` (validation.ts imports `$lib`, which plain Node cannot load) and a spec keeps the two equal.
- Description assembly per the spec: quest description, summary unless the description's text already starts with it, description; blank lines between, empty parts skipped.

The renderer is safe by construction, so the conversion is about showing the text right; removing scripts and unsafe links here keeps the stored Markdown clean for the editor too. The specs render the converted Markdown with `renderMarkdown` and check for no `<script`, no `javascript:` href and no event-handler attributes.

Alternative: sanitize-html before turndown. Rejected: a second dependency for what turndown's `remove` and two rules cover.

### D5. History

Action renames per the spec. The board's `historyText` reads `from`/`to` from metadata for `handed_over` and `taken_over`, so the importer sets `from` = previous assignee and `to` = new assignee from Puckstack's `previousAssigneeId` / `newAssigneeId`, resolved; `given_back` gets `late: true` when Puckstack recorded a penalty. Puckstack's original action and metadata stay under `puckstack` (user ids there are left as Puckstack ids: they are a record, not references). Unknown actions become `puckstack_<action>` so nothing is dropped and nothing misleading is shown.

### D6. Proofs and images

Each `proof_submitted` row → one `task_proofs` row (`id` = history id, `submitted_by` = actor, `body_md` = converted description, `links` = http(s) links only, `images` = copied names). Image source key = the URL's path from `proof/` on (the public URL's prefix is not known here and does not matter). Target name = first 32 hex characters of SHA-256 of the source key + `.` + the extension `checkImage` returns, so a rerun computes the same key and `exists` skips it.

The core takes two narrow seams: an image source with `get(key)` only, and a target with `exists` and `put` (`Pick<Storage, …>`). Image sources, chosen on the command line: `--images-dir <dir>` (a folder holding the bucket's objects at their keys, e.g. from `mc mirror`, for rehearsals) or the S3 API through `PUCKSTACK_S3_ENDPOINT`, `PUCKSTACK_S3_REGION`, `PUCKSTACK_S3_BUCKET`, `PUCKSTACK_S3_ACCESS_KEY_ID`, `PUCKSTACK_S3_SECRET_ACCESS_KEY`, read with the same `createS3Storage` the app uses; the target is `createS3Storage(readStorageConfig(process.env))`. `--no-images` imports proofs without images and lists what was left, including image URLs that name no bucket key (a problem when images are copied, since Puckstack accepted any URL in the proof form before August 2026); it is the way past a bucket that cannot be read on the night. The rehearsal folder target writes each image aside and renames it, so an interrupted run leaves nothing a rerun would take as stored. Errors name variables, never values.

Order, because storage is async and better-sqlite3 transactions are sync:

1. Read Puckstack and build the whole plan (pure).
2. Read and check every image (no writes). Any failure → problem; stop before writing anything.
3. Not a dry run: `put` each image not yet stored, then confirm each with `exists`.
4. One `BEGIN IMMEDIATE` transaction: insert, verify, commit or roll back. Immediate, because the app keeps running on cutover night: the write lock is taken up front (waiting out `busy_timeout`), so nothing else can write between the two money readings and fail the check, and SQLite never has to upgrade a stale read snapshot.

If step 4 rolls back after step 3, the bucket keeps objects under `tasks/<id>/` that no proof lists. They are never served (the serving route requires a proof to list the name) and a later run reuses them.

### D7. Report and verification

The report holds names, never emails (matches say "by Puckstack id" or "by email"), because it is kept after the run, and it replaces control characters, because titles and names are Puckstack users' text printed to the operator's terminal. `formatReport` prints sections: header (dry run, workspace, counts), people, groups, tasks (one block per task with its comments, events, proofs and images), check by hand, warnings, problems, counts by old and new state. Verification inside the transaction: every planned task present by legacy id; for imported tasks, counts by state equal the plan's counts (rows already present keep their current state and are compared to it, reported as already present); every image name a newly inserted proof lists was confirmed stored; `ledger_entries` row count and the sum of `user.eco`, `user.xp` unchanged.

## Risks / Trade-offs

- [Production data differs from the fixture] → The real DDL is used, the dry run is the first cutover step, and the report lists every row for a human to read.
- [Puckstack's public image URL prefix unknown] → Keys are taken from `proof/` onward, independent of the prefix; an unreadable image is a problem, not a silent skip.
- [A held task's due date already passed] → The board materialises it on the next page load (overdue, then release with a penalty after 48 h), which is what Puckstack would have done. The production counts show none held; the check-by-hand list names any that appear before the freeze.
- [Email matching hands work to the wrong person] → The shared resolver refuses an email match onto a user linked to another Puckstack id; the report shows every match and how it was made.
- [A quest finished on the board after import] → `settleGroupTx` pays the finishing bonus when the last open step is approved, split over every done step including imported ones. Puckstack pays it only on completion, so an unfinished quest's bonus was never paid and is paid once (the ledger's group source is unique). A quest finished in Puckstack is never settled again: settlement runs only on an approval or a step cancel, and done steps take neither.
- [Long descriptions] → Kept whole; the report warns when one exceeds the board's 5000-character form limit so it can be shortened before someone edits it.

## Migration Plan

Cutover runbook step 6, after `0007`, `0008` and the Offcoin import, before merging #25 and #26:

1. Fresh copy of `puckstack.db` beside the ecohubsOS app; ecohubsOS database backed up.
2. `node --experimental-strip-types --env-file=.env scripts/import-puckstack.ts --puckstack-db <copy> --target-db local.db --dry-run`, with the `PUCKSTACK_S3_*` variables in an env file that is not committed; read the report.
3. Same without `--dry-run`. Keep the report.
4. Verify: task counts per state equal step 0's, the four proof images open on the task pages.

Rollback: restore the ecohubsOS backup (runbook). Copied images under `tasks/` are harmless and can be left.

## Open Questions

None blocking. The real image source (S3 credentials or a mirror) is chosen on the night; both are supported.
