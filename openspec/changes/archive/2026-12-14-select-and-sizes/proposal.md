## Why

The task board is moving from Puckstack into ecohubsOS (plan: "Moving tasks from Puckstack into ecohubsOS", build order PR 1). Its create form needs two things that don't exist yet: a select that can show a one-line description and a reward next to each choice, which the browser's own `<select>` cannot, and one place that says what each task size pays. Both have no dependencies, so they land first and the task form (PR 3) only has to use them.

## What Changes

- New `$lib/components/Select.svelte`: a designed single-choice select. A button shows the chosen option (its name, its description and its value on the right); it opens a list where each option has a name, a one-line description and a value on the right. Keyboard: arrow keys, Home/End, Enter/Space, Escape, Tab, type-ahead. Correct ARIA (select-only combobox with a listbox popup). Label, hint and error message are part of the component so they are always wired to it. Options can be disabled ("grayed out and can't be picked").
- New isomorphic `$lib/tasks/sizes.ts`: the four task sizes, Trivial / Easy / Medium / Hard, at 30 / 100 / 250 / 475 ECO, each with its one-line description. XP is derived from ECO through the same rule grants use, so tasks and grants cannot drift apart.
- `xpFromEco` moves from `$lib/server/rewards.ts` into `$lib/policy.ts` so client code (the sizes table) can use it. `$lib/server/rewards.ts` re-exports it; every existing import keeps working and the rounding rule stays in one place.
- OpenSpec is set up in the repo (`openspec init --tools claude`): `openspec/` with a project context in `config.yaml`, plus the `/opsx:*` commands and `openspec-*` skills under `.claude/`. Later task-board PRs follow this setup.
- Nothing uses `Select.svelte` or `sizes.ts` yet.

Left out on purpose, though the design shows it:

- The create form itself, the "What it pays" panel and the Who can work on it options (with "34 people" counts): PR 3, which needs the tasks tables and policy.
- The rewards page's member picker: it is a search combobox, a different pattern, and stays as it is.
- Multi-select: Starts after uses checkbox pills, not this select.

## Capabilities

### New Capabilities

- `select-component`: the designed single-choice select — what it shows closed and open, keyboard behaviour, ARIA, disabled options, error and hint, and form submission.
- `task-sizes`: the four task sizes, their ECO amounts and descriptions, and how XP is derived.

### Modified Capabilities

(none — `openspec/specs/` is empty before this change)

## Impact

- New files: `src/lib/components/Select.svelte`, `src/lib/components/Select.svelte.spec.ts`, `src/lib/tasks/sizes.ts`, `src/lib/tasks/sizes.spec.ts`.
- Changed: `src/lib/policy.ts` (gains `xpFromEco`), `src/lib/server/rewards.ts` (re-exports it), a doc comment in `src/lib/wayfinder/videos.ts`.
- Tooling: `openspec/`, `.claude/commands/opsx/`, `.claude/skills/openspec-*`.
- No database, API or dependency changes. No member-visible change until PR 3.
