# puckstack-import Specification

## Purpose

The one-time cutover import of EcoHubs' Puckstack tasks, quests, comments, history and proofs into the task board: people matched to members, states and dates mapped, text made safe Markdown, proof images copied with the upload checks, no ECO or XP written, safe to run twice, dry run first.

## Requirements

### Requirement: One workspace, every task

The importer SHALL read a copy of Puckstack's SQLite database read-only, select the workspace by its slug (`ecohubs` by default), and import every task and quest of that workspace and nothing from any other workspace. Each imported task SHALL keep its Puckstack task id as both its ecohubsOS id and its `legacy_puckstack_id`, and each imported group its Puckstack quest id as both, so `/tasks/legacy/[puckstackId]` finds them.

#### Scenario: Another workspace's task

- **WHEN** the Puckstack database holds tasks in `ecohubs` and in a test workspace
- **THEN** only the `ecohubs` tasks are imported

#### Scenario: Legacy link

- **WHEN** a task with Puckstack id `P-TASK` has been imported
- **THEN** the ecohubsOS task with id `P-TASK` has `legacy_puckstack_id` `P-TASK`

#### Scenario: Unknown workspace

- **WHEN** no workspace has the given slug
- **THEN** the importer stops with an error and writes nothing

### Requirement: People resolved without guessing

The importer SHALL resolve every Puckstack user it meets (creator, assignee, takeover requester, comment author, history actor, proof submitter, dispute raiser) with the shared identity resolver: their Puckstack id against `user.puckstack_user_id`, then their Puckstack email against an ecohubsOS email ignoring case, never onto a user already linked to a different Puckstack id. An unmatched creator or assignee SHALL leave the user column empty and keep the Puckstack name in `legacy_creator_name` or `legacy_assignee_name`; any other unmatched person SHALL leave the user column empty. A `taken`, `overdue` or `changes_requested` task whose assignee is unmatched SHALL be a problem, because nobody could finish or give it back; an `in_review` one SHALL be imported and listed. The report SHALL list every person by name with how they matched or why not, and SHALL never print an email address.

#### Scenario: Matched by Puckstack id

- **WHEN** a task's creator has Puckstack id P1 and an ecohubsOS user has `puckstack_user_id` P1
- **THEN** the task's `creator_id` is that user and `legacy_creator_name` is empty

#### Scenario: Held by someone unmatched

- **WHEN** a `taken` task's assignee matches no ecohubsOS user
- **THEN** the run reports a problem and writes nothing

#### Scenario: Email of someone linked elsewhere

- **WHEN** a done task's assignee P2 is unlinked, and the ecohubsOS user with P2's email is linked to Puckstack id P9
- **THEN** the task's `assignee_id` is empty, `legacy_assignee_name` is P2's Puckstack name, and the report lists P2 as unmatched with that reason

### Requirement: States mapped to the board's

The importer SHALL map Puckstack states as follows: `draft` and `open` to `open`; `taken` and `overdue` to the same state; `proof_submitted` to `in_review`; `disputed` to `in_review`, with the open dispute's reason added as a comment by the person who raised it; `rejected` to `changes_requested` with the same assignee; `approved` to `done`; `archived` and `cancelled` to the same state. Every task in `taken`, `overdue`, `in_review` or `changes_requested` SHALL be listed in the report to check by hand.

#### Scenario: Waiting quest step

- **WHEN** a quest step is `draft` because its prerequisite is not approved
- **THEN** it is imported as `open`, with its dependency, so the board shows it as waiting

#### Scenario: Disputed task

- **WHEN** a task is `disputed` with an unresolved dispute reading "The photos show another garden"
- **THEN** it is imported as `in_review` and carries a comment by the person who raised the dispute containing that reason

#### Scenario: Rejected task

- **WHEN** a task is `rejected`
- **THEN** it is imported as `changes_requested` with the same assignee and appears in the report's check-by-hand list

### Requirement: Dates and flags from deadlines and history

The importer SHALL set `due_at` from the task's newest `task_deadlines` row, except that a `changes_requested` task SHALL get the import time plus the board's 7 days to finish, as a request for changes does on the board, and so SHALL a `taken` task whose newest deadline is not after its latest take or that has no deadline row, with a warning: Puckstack's scheduler ignores a deadline set before the take (a quest's deadlines date from the quest's creation) and never makes a task without one overdue, so the board must not find its date already passed. An `overdue` task with no deadline row SHALL get `taken_at` plus 7 days, with a warning. `taken_at` SHALL be the time of the latest take, takeover or hand-over in the history; `submitted_at` the time of the latest proof; `completed_at` the time of the latest approval for a done task (an `approved` history row, or a `dispute_resolved` row whose outcome approved the task), or its last update when there is none (the board's Done list sorts on it); `archived_at` Puckstack's `archived_at`, or the task's last update when that is empty, for an archived task. `went_overdue` SHALL be set when the task is `overdue` or its history shows a missed deadline since the latest take. `bonus_earned` SHALL be set for an `in_review`, `changes_requested` or `done` task when a proof arrived since the latest take, Puckstack's `reward_eco_current` is still above its `reward_eco`, and no deadline was missed since the take. Puckstack keeps the multiplier in `reward_eco_current` through its bonus phase (until a deadline with a multiplier above 1, or 3 days after a take without a deadline), drops it only from taken tasks, and pays what is left on approval. The flag SHALL stay clear while no proof has arrived, because the board sets it on the first proof.

#### Scenario: Proof on time

- **WHEN** a task was taken with a 1.25 multiplier and a deadline of 7 days, its proof arrived on day 5, and `reward_eco_current` is 125 on a reward of 100
- **THEN** it is imported with `bonus_earned` set and `due_at` at that deadline

#### Scenario: Proof within the no-deadline bonus phase

- **WHEN** a task was taken without a deadline, its proof arrived on day 2, and `reward_eco_current` is 125 on a reward of 100
- **THEN** it is imported with `bonus_earned` set

#### Scenario: Late proof

- **WHEN** a task's history shows `deadline_missed` after the take, followed by a proof
- **THEN** it is imported with `went_overdue` set and `bonus_earned` clear

#### Scenario: Taken, nothing sent yet

- **WHEN** a task is `taken` with a 1.25 deadline after its take and no proof
- **THEN** it is imported as `taken` with `due_at` from that deadline and `bonus_earned` clear

#### Scenario: Quest step taken after its deadline passed

- **WHEN** a quest step's only deadline, set when the quest was created, passed before the step was taken
- **THEN** it is imported as `taken`, due 7 days from the import, not overdue, with a warning

### Requirement: Size and reward

The importer SHALL derive each task's size from its Puckstack base reward with Puckstack's own thresholds (up to 50 Trivial, up to 150 Easy, up to 350 Medium, otherwise Hard, so Epic becomes Hard), and SHALL keep the Puckstack base reward (`reward_eco`, not `reward_eco_current`) as the task's `reward_eco`. A quest's `reward_bonus_eco` SHALL become the group's `bonus_eco`.

#### Scenario: Epic task

- **WHEN** a Puckstack task promised 800 ECO
- **THEN** it is imported as Hard with `reward_eco` 800

#### Scenario: Reward kept

- **WHEN** a Puckstack task promised 120 ECO
- **THEN** it is imported as Easy with `reward_eco` 120, not the size's 100

### Requirement: Text becomes safe Markdown

The importer SHALL convert every imported text to Markdown. Puckstack's plain fields (summary, proof text, dispute reason) SHALL have their HTML entities decoded and be kept as written, tag-like text included, because Puckstack stored them raw until an edit and showed them as text. Its mixed fields (description, deliverable, quest description, comments) SHALL go through `turndown` when they contain HTML tags, with scripts, styles, frames, forms and embedded objects removed and links kept only when they are http, https or mailto, and otherwise be decoded and kept as written. Titles and names SHALL be decoded with whitespace collapsed, tag-like text kept. A title, description or deliverable outside the board's field limits SHALL be imported as it is, with a warning, since the board's edit form refuses it until it is fixed. A task's description SHALL be, in order and separated by blank lines: the quest description (step 1 only), the old summary (unless the description already starts with it), and the converted description.

#### Scenario: HTML description

- **WHEN** a description is `<p>Plant <strong>three</strong> trees</p><script>steal()</script>`
- **THEN** the imported description is `Plant **three** trees` and contains nothing of the script

#### Scenario: Unsafe link

- **WHEN** a description contains `<a href="javascript:alert(1)">click</a>`
- **THEN** the imported Markdown contains the text `click` and no `javascript:` link

#### Scenario: Escaped plain text

- **WHEN** a comment was stored as `Tom &amp; Jerry`
- **THEN** the imported comment reads `Tom & Jerry`

#### Scenario: Raw title

- **WHEN** a never-edited task is titled `Fix <head> meta tags`
- **THEN** the imported title is `Fix <head> meta tags`

#### Scenario: Summary first

- **WHEN** a task has summary "Fix the gate" and description "<p>The latch is broken.</p>"
- **THEN** its description is "Fix the gate", a blank line, then "The latch is broken."

### Requirement: Quests become tasks with steps

The importer SHALL turn each quest of the workspace into a task group with its title, bonus and creation date, created by the creator of its first step. Its steps SHALL be ordered so that every step comes after the steps it depends on, and among steps that are ready by Puckstack's `sequence` (empty on quests created before that column existed), then creation time, then insertion order; they SHALL be numbered from 0 in `step_index`. The quest description SHALL open step 1's description, quest comments SHALL be imported as comments on step 1, and each `quest_dependencies` row between two steps of the quest SHALL become a `task_dependencies` row; a dependency on a task outside the quest SHALL be skipped with a warning.

#### Scenario: Quest with three steps

- **WHEN** a quest has three steps where step 3 depends on step 2
- **THEN** one group exists with three tasks at `step_index` 0, 1 and 2, and step 3 depends on step 2

#### Scenario: Quest without sequence numbers

- **WHEN** a quest's steps have no `sequence`, "Write" was inserted before "Research", and "Write" depends on "Research"
- **THEN** "Research" is step 1 and "Write" step 2

#### Scenario: Quest comment

- **WHEN** a quest has a comment
- **THEN** that comment appears on step 1

### Requirement: Comments, history and proofs come across

The importer SHALL import every task comment with its author and date, and every history row as a `task_events` row with the same id and date, renaming actions the board shows (`created`, `task_created` to `created`; `taken`; `proof_submitted` to `submitted`; `approved`; `vote_approve` to `review_approved`; `rejected` to `changes_requested`; `takeover_requested`; `takeover_declined` to `kept`; `takeover_completed` to `taken_over`; `handed_over`; `deadline_missed` to `went_overdue`; `auto_released`; `released`; `abandoned` to `given_back`; `cancelled`; `resumed` to `reopened`; `archived`; `edited`), keeping any other action as `puckstack_<action>`, which the page does not show. User ids in event metadata SHALL be replaced by resolved ecohubsOS ids and the original action and metadata kept under `puckstack`. Each `proof_submitted` row SHALL also become a `task_proofs` row with its text, its http(s) links and its copied images. Each task SHALL get one `imported` event at import time.

#### Scenario: Proof from history

- **WHEN** a `proof_submitted` history row holds a description, one link and one image
- **THEN** a proof with that text, that link and the copied image's name exists, and a `submitted` event with the same id

#### Scenario: Unknown action

- **WHEN** a history row has action `quest_completed`
- **THEN** it is imported as `puckstack_quest_completed`

### Requirement: Proof images copied with the upload checks

The importer SHALL read each proof image from Puckstack's object store (its S3 API, or a local folder mirroring the bucket), check its bytes with the same policy the board applies to uploads (WebP or JPEG, at most 1 MB and 1600 px, no EXIF or XMP), and store it at `tasks/<task id>/<name>`, where the name is derived from the source key so a second run finds it. An image already stored SHALL not be written again. A dry run SHALL read and check images and write none. An image that cannot be read or fails the check SHALL be a problem. With `--no-images`, proofs SHALL be imported without images and the report SHALL list the images left behind, including any image URL that names no bucket key, which with images is a problem.

#### Scenario: Image copied

- **WHEN** a proof lists a Puckstack image URL whose object is a 1280 px WebP without metadata
- **THEN** the object is stored at `tasks/<task id>/<name>.webp` and the proof's `images` lists that name

#### Scenario: Image with EXIF

- **WHEN** a proof image still carries EXIF
- **THEN** it is not stored, the report names it, and the run is rolled back as a problem

### Requirement: No ledger writes

The importer SHALL NOT write `ledger_entries`, `user.eco` or `user.xp`, and SHALL NOT pay, penalise or settle any task or group bonus.

#### Scenario: Done tasks imported

- **WHEN** the importer imports approved tasks and a completed quest
- **THEN** `ledger_entries` and every user's `eco` and `xp` are unchanged

### Requirement: Finished tasks keep what was paid

The importer SHALL read, from the rows the Offcoin import wrote, the ECO the assignee was paid for a task and store it as `paidEco` on the task's last approval event. The report SHALL show each payment, how many finished tasks have one, and name every finished task without one.

#### Scenario: Paid with a bonus and a late cut

- **WHEN** Offcoin paid 507 ECO for a finished task of 450 ECO
- **THEN** its last approval event holds `paidEco` 507 and the report says "paid 507 ECO"

#### Scenario: No payment found

- **WHEN** a finished task has no Offcoin payment in the ledger
- **THEN** no `paidEco` is stored and the report says "NO PAYMENT FOUND in the ledger"

### Requirement: Safe to run twice

The importer SHALL key every row it writes on its Puckstack source id (task, quest, comment, history row, dispute) and SHALL skip rows already present without changing them, so a second run against the same databases adds nothing and keeps edits made after the first.

#### Scenario: Second run

- **WHEN** the importer runs twice against the same databases
- **THEN** the second run inserts no row, copies no image, and reports every row as already present

### Requirement: Dry run, report and verification

The importer SHALL write the database in one transaction, rolled back on `--dry-run` and when verification finds a problem, and SHALL print a report listing every task (Puckstack id, title, old and new state, size and reward, creator and assignee with how they matched), every group, comment, event and proof with its images, every person, the check-by-hand list, warnings (such as a description longer than the board's 5000-character limit), and counts by old and new state. Verification SHALL fail when an imported task is missing, a state count differs from the mapping, a proof lists an image that is not stored (outside a dry run), or any ledger row or user balance changed. The script SHALL exit 0 when clean, 1 on a problem and 2 on bad arguments.

#### Scenario: Dry run writes nothing

- **WHEN** the importer runs with `--dry-run`
- **THEN** the report is the same as a real run's and the database and bucket are unchanged

#### Scenario: Problem rolls back

- **WHEN** a real run finds an image that fails the checks
- **THEN** no row is written and the script exits 1
