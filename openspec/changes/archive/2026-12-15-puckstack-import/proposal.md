## Why

The task board (#26) replaces Puckstack on cutover night, but EcoHubs' 27 Puckstack tasks, 3 quests, their comments, history and 4 proofs with images live only in Puckstack's database and MinIO. Members must find their past and open work on `/tasks`, and old Puckstack links must keep working through `/tasks/legacy/[puckstackId]`. The ECO and XP those tasks paid already arrive through the Offcoin import (#25), so this import must move the work and never the money.

## What Changes

- New script `scripts/import-puckstack.ts`, run by hand on cutover night (core in `src/lib/server/import/puckstack.ts`): reads a copy of Puckstack's SQLite database for one workspace and writes `tasks`, `task_groups`, `task_dependencies`, `task_comments`, `task_events` and `task_proofs` in ecohubsOS.
- People resolved with the identity resolver from #25 (Puckstack id, then email, never onto a user linked to another Puckstack id); unmatched creators and assignees keep their Puckstack name in `legacy_creator_name` / `legacy_assignee_name`.
- Puckstack's ten states mapped to the board's eight, with `due_at`, `taken_at`, `bonus_earned` and `went_overdue` derived from deadline rows and history. Size from the old reward with Puckstack's thresholds (Epic becomes Hard); `reward_eco` keeps what the task promised.
- Description, summary, deliverable, comments and proof text converted from Puckstack's HTML or escaped text to Markdown with `turndown` (new dev dependency, used only by the script), stripped of scripts and unsafe links, so #26's Markdown renderer shows it as written.
- Quests become task groups: the quest description opens step 1's description, quest comments go on step 1, quest dependencies become "starts after".
- Proof images copied from Puckstack's MinIO (S3 API, or a local mirror for rehearsals) into SeaweedFS at `tasks/<task id>/<name>`, after the same byte checks #26 applies to uploads.
- `--dry-run`, a report listing every task, comment, event, proof and image, verification that rolls everything back on a problem, and a second run that adds nothing.
- `src/lib/server/tasks/images.ts` loses its `$lib` imports (the image name rule moves to `src/lib/tasks/types.ts`) so the plain-Node script can share the upload checks.
- **No ledger writes.** The importer never touches `ledger_entries`, `user.eco` or `user.xp`.

Left out, with why:

- Puckstack's `task_approvals` (votes) are not turned into `task_reviews`: one vote decided every task, and the `approved` / `changes_requested` history events already say who decided. A rejected task gets no reviewer note because Puckstack never stored one.
- `task_votes` (priority), `notifications`, `member_stats` and achievements: the board dropped them (plan, "What this leaves out on purpose"); achievements are exported by the Offcoin importer.
- Other Puckstack workspaces: one-person test spaces that keep running until Puckstack retires.
- Puckstack's `level_required` beyond a coarse mapping to "who can work on it", and `permission_required` (never implemented).
- Updating `user.puckstack_user_id` for people matched by email: identity changes stay with the member directory, not a one-off import.

## Capabilities

### New Capabilities

- `puckstack-import`: the cutover import of Puckstack tasks, quests, comments, history and proofs (with images) into the task board, its state mapping, Markdown conversion, idempotence, dry run and report.

### Modified Capabilities

(none: the board's specs already describe the `legacy_*` columns and the legacy redirect this import fills.)

## Impact

- New: `scripts/import-puckstack.ts`, `src/lib/server/import/puckstack.ts`, `src/lib/server/import/puckstack-markdown.ts`, specs and a fixture with Puckstack's real schema.
- Changed: `src/lib/server/tasks/images.ts`, `src/lib/tasks/types.ts`, `src/lib/tasks/validation.ts` (image name rule moved, same value).
- Dependency: `turndown` and `@types/turndown` as dev dependencies (the server's `pnpm install` installs them).
- Cutover runbook: run after `0008_tasks.sql` and the Offcoin import, before the merge of #25 and #26. Reads Puckstack and MinIO read-only; writes the ecohubsOS database and the `ecohubsos` bucket.
