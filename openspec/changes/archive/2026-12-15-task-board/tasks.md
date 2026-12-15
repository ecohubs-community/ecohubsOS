## 1. Schema

- [x] 1.1 Write `drizzle/0008_tasks.sql` (header, `-bail`, `BEGIN TRANSACTION`, `IF NOT EXISTS`, inspect queries)
- [x] 1.2 Add the seven tables and their types/unions to `schema.ts`
- [x] 1.3 Add them to the fixture DDL and `FIXTURE_TABLES`; a `seedTask` helper
- [x] 1.4 Verify the migration on a scratch copy of the schema: applies, re-applies cleanly
- Tests: `fixture.spec.ts` drift guard passes with the new tables

## 2. Rules (isomorphic)

- [x] 2.1 `policy.ts`: the five `task.*` capabilities, `POLICY.levels.someExperience` / `experienced` / `review` / `steps` / `takeover`, `POLICY.tasks` (days, percentages, limits), `levelName`
- [x] 2.2 `$lib/tasks/actions.ts`: `availableActions`, audience check, reviewer check
- [x] 2.3 `$lib/tasks/payout.ts`: payout, penalty, group bonus, shares
- [x] 2.4 `$lib/tasks/words.ts` and `$lib/tasks/situation.ts`: labels and the action-box situation table
- [x] 2.5 `$lib/tasks/validation.ts`: field limits and validators
- Tests: table-driven `actions.spec.ts` (every state × viewer × audience), `payout.spec.ts` (rounding, boosts, shares), `situation.spec.ts` (all 15 cases), `validation.spec.ts`, `policy.spec.ts` for level names

## 3. Lifecycle service

- [x] 3.1 `$lib/server/tasks/service.ts`: create (task or group), take, submit, give back, request takeover, keep, hand over, review, approve anyway, release, cancel, reopen, archive, edit, comment; `TaskError`
- [x] 3.2 Payout, penalty and group settlement inside the transitions' transactions; promotion after commit; exited members not paid
- [x] 3.3 `$lib/server/tasks/materialise.ts`
- [x] 3.4 `$lib/server/tasks/queries.ts`: cards, detail, viewer context, to-dos, leaderboard, audience counts
- [x] 3.5 `membership-exit.ts`: release held tasks first; `participation.ts`: source `task`
- Tests: fixture specs for every transition with its payout or penalty, the race (second take gets 409), steps unlocking (including after a cancelled or archived prerequisite), the bonus split (two steps by one person, cancelled step, settlement at cancel), takeover with and without an answer, takeover dropped when the requester left, free give-back, the on-time bonus surviving a change request and not returning after keep, auto-release, materialising twice, approve anyway over the steward's own changes request, the exit release, exited assignee not paid

## 4. API

- [x] 4.1 `GET/POST /api/tasks`, `GET/PATCH /api/tasks/[id]`
- [x] 4.2 One `POST` per action under `/api/tasks/[id]/`, comments
- [x] 4.3 `POST /api/tasks/[id]/images` and `GET /api/tasks/[id]/images/[file]` with the memory storage
- [x] 4.4 `/tasks/legacy/[puckstackId]`
- [x] 4.5 `rateLimit.ts`: task create, comment and image upload limits
- Tests: route specs for capability refusals, image checks (renamed PNG, EXIF, oversize, not the assignee), serving (unlisted file 404, bad name 400, headers), legacy redirect

## 5. Notifications

- [x] 5.1 `discord.ts`: `allowed_mentions: {parse: []}`; `$lib/server/tasks/discord.ts` new/finished posts
- [x] 5.2 `$lib/todo.ts` task kinds; Home load and list; `badges.svelte.ts` `tasks` key; `Sidebar.svelte` mapping
- [x] 5.3 `nav.ts`: Tasks → `/tasks`; Home's "Find a task" link
- Tests: `discord` body spec, `todo.spec.ts` task kinds, `nav.spec.ts`

## 6. Pages

- [x] 6.1 `MarkdownField.svelte` with Bold, List, Link
- [x] 6.2 `/tasks` list: tabs, cards, group card, Running late, Someone is on it, empty states, first-visit help, This month
- [x] 6.3 `scale-image.ts`: optional quality and file name, used by the submit form
- [x] 6.4 `/tasks/[id]`: main column, `ActionBox`, steps panel, submit form (phone layout), review form, comments, history
- [x] 6.5 `/tasks/new` and `/tasks/[id]/edit`: fields, Select for size and audience, steps, Starts after pills, What it pays
- [x] 6.6 `TopBar.svelte`: level name
- [x] 6.7 `$lib/markdown.ts`: Markdown rendered safely on the server for the task page, with XSS specs
- [x] Tests: `ActionBox.svelte.spec.ts`, `TaskForm.svelte.spec.ts` (steps, reorder drops forward links, size error), `MarkdownField.svelte.spec.ts`; svelte-autofixer clean

## 7. Verification

- [x] 7.1 `pnpm check`, `pnpm test:unit -- --run`, eslint and prettier on changed files
- [x] 7.2 Playwright (`e2e/tasks.test.ts`, opt-in, scratch DB and signed session cookies): create a task with two steps, take step 1, submit, approve, see step 2 open
- [x] 7.3 Browser check at desktop and 375 px: list, task page, submit form, create form
