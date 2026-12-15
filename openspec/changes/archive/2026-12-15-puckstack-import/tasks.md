## 1. Shared code the plain-Node script can load

- [x] 1.1 Move `IMAGE_NAME` into `src/lib/tasks/types.ts`, re-export it from `validation.ts`, and switch `src/lib/server/tasks/images.ts` to relative `.ts` imports with no `$lib`
- [x] 1.2 Add `turndown` and `@types/turndown` as dev dependencies
- [x] 1.3 Tests: existing `validation.spec.ts` and the image route specs still pass unchanged

## 2. Text conversion (`src/lib/server/import/puckstack-markdown.ts`)

- [x] 2.1 `toMarkdown` (HTML through turndown with removals, link and image rules; tag-free text entity-decoded), `toPlainText`, `assembleDescription`
- [x] 2.2 Tests: `puckstack-markdown.spec.ts` — headings, lists, bold, links kept and dropped, scripts/styles/iframes removed, images, entities, plain text line breaks, summary dedupe, and every output rendered through `renderMarkdown` with no `<script`, `javascript:` or `on…=` attribute

## 3. Importer core (`src/lib/server/import/puckstack.ts`)

- [x] 3.1 Read the workspace, users, tasks, details, deadlines, history (double-decoded metadata), comments, disputes, quests, quest dependencies and quest comments
- [x] 3.2 Plan: resolve people, map states and derived fields, size and reward, descriptions, groups and steps, dependencies, comments (task, quest on step 1, dispute), events with renamed actions and remapped metadata, proofs, the `imported` event
- [x] 3.3 Images: read and check every image from the source, derive target names, copy unless dry run or present, confirm stored; `--no-images` mode
- [x] 3.4 Write in one transaction with `ON CONFLICT DO NOTHING`, existing tasks found by legacy id, verification (tasks present, state counts, images stored, ledger and balances unchanged), rollback on dry run or a problem
- [x] 3.5 `formatReport` listing every person, group, task with its comments, events, proofs and images, the check-by-hand list, warnings, problems and state counts
- [x] 3.6 Tests: `puckstack.spec.ts` against a fixture Puckstack database built from Puckstack's real DDL and the shared target fixture, with memory storage for both image source and target — workspace scoping, identity (id, email, linked elsewhere, legacy names, held by someone unmatched, no email in the report), every state row of the mapping, due/taken/completed/bonus/overdue derivations and their fallbacks (a deadline that predates the take, the no-deadline bonus phase), raw plain text kept as written, field limits pinned to the board's, size thresholds and Epic, kept reward, quests (steps, order, dependencies, a dependency outside the quest, description, comments), history renames and metadata, proofs and links, images copied with checks and a failing image rolling back, `--no-images`, no ledger writes, second run adds nothing, dry run writes nothing, report lists every row; step order without `sequence`
- [x] 3.7 Tests: `puckstack-board.db.spec.ts` — an imported quest read back through the board's `taskDetail`, `listTasks` and `proofListsImage`

## 4. CLI (`scripts/import-puckstack.ts`)

- [x] 4.1 Arguments (`--puckstack-db`, `--target-db`, `--workspace`, `--images-dir`, `--no-images`, `--dry-run`), image source and target storage from env names, exit codes 0/1/2, never printing a secret
- [x] 4.2 Tests: rehearsal by hand against a local Puckstack dev database copy, a scratch ecohubsOS database with 0007 and 0008 applied, a local image folder and dry run, real run, rerun and a bad-arguments run (results and exit codes in the PR)

## 5. Verify

- [x] 5.1 `pnpm check`, `pnpm lint` on changed files, `pnpm test:unit -- --run`
