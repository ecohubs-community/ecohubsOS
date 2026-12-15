# task-lifecycle Specification

## Purpose

The eight states a task moves through, who may do what in each (`availableActions` in `$lib/tasks/actions.ts`, shared by the server and the pages), and how deadlines, takeovers and releases happen on read without a scheduler. Every transition is a guarded `UPDATE … WHERE state = ?`.
## Requirements
### Requirement: Eight task states

A task SHALL be in exactly one of `open`, `taken`, `overdue`, `in_review`, `changes_requested`, `done`, `cancelled`, `archived`. A step whose "Starts after" steps are not all settled (done, cancelled, or archived after either) SHALL be `open` and shown as waiting; waiting SHALL be computed, never stored.

#### Scenario: A step waits for its earlier step

- **WHEN** step 3 starts after step 2 and step 2 is taken
- **THEN** step 3 is `open`, shows "Waits for step 2", and nobody can take it

#### Scenario: A cancelled earlier step no longer holds a step back

- **WHEN** step 3 starts after step 2 and step 2 is cancelled
- **THEN** step 3 can be taken

### Requirement: Transitions are conditional updates

Every state change SHALL be applied as one `UPDATE … WHERE id = ? AND state = ?` (plus any assignee condition the action needs) in the same synchronous transaction as its `task_events` row and any ledger write. When no row changes, the action SHALL fail with a conflict and write nothing.

#### Scenario: Two people take the same task at once

- **WHEN** Ana and Jonas both send "I'll do it" for the same open task
- **THEN** exactly one of them holds the task, the other gets a 409 saying someone else just took it, and there is one `taken` event

#### Scenario: An approval races a cancel

- **WHEN** a steward cancels a task while a reviewer approves it
- **THEN** only the one that commits first takes effect and no payout follows a cancel

### Requirement: One function decides what a viewer may do

`availableActions(task, viewer)` in `$lib/tasks/actions.ts` SHALL be the only place that decides which actions a viewer may take on a task, from the task's state, dependencies, assignee, creator, takeover request and the viewer's role, status, level and number of tasks in progress. It SHALL also return why the main action is not available when that is the case (not your level, holding 3 tasks, trial member and late task). Pages SHALL draw their buttons from it and every task API route SHALL refuse with 403 or 409 any action it does not list.

#### Scenario: The button and the server agree

- **WHEN** a trial member opens an overdue task held by someone else
- **THEN** the action box shows no "Can I take over?" button, and `POST /api/tasks/[id]/request-takeover` from that member returns 403

#### Scenario: Every state, role and audience is covered

- **WHEN** the table-driven spec runs every state × viewer role (trial, member at Level 0–2, steward, admin; as creator, assignee, other) × "Who can work on it"
- **THEN** each combination returns the actions the rules below allow and no others

### Requirement: Who can take a task

A viewer SHALL be able to take an open, not-waiting task when they have `task.take` (every active member, trial included), they are not already holding 3 tasks in progress (`taken`, `overdue` or `changes_requested`), and the task's "Who can work on it" allows them: Everyone (any level), Some experience (Level 1+), Experienced Member (Level 2+), A steward (Steward or Admin role), An admin (Admin role). Stewards and admins SHALL always qualify for Everyone, Some experience and Experienced Member. Taking SHALL set the assignee, `taken_at`, `due_at` = now + 7 days, clear `bonus_earned` and record participation.

#### Scenario: Taking gives 7 days

- **WHEN** a member takes an open Everyone task on Monday at 10:00
- **THEN** it is `taken` by them with a due date of the next Monday at 10:00

#### Scenario: Not for your level yet

- **WHEN** a Level 1 member opens an Experienced Member task
- **THEN** no take action is offered and the reason says it is for Level 2 and up

#### Scenario: Holding three already

- **WHEN** a member holds 3 tasks that are taken, overdue or need changes
- **THEN** they cannot take a fourth, and a task waiting for a check does not count toward the 3

#### Scenario: A steward takes an Experienced Member task

- **WHEN** a Level 0 steward opens an Experienced Member task
- **THEN** they can take it

### Requirement: Sending in work and giving it back

The assignee SHALL be able to send in work from `taken`, `overdue` or `changes_requested` (state becomes `in_review`), and give the task back from `taken`, `overdue` or `changes_requested` (state becomes `open`, assignee cleared). Giving back from `taken` or `changes_requested` SHALL cost nothing; giving back from `overdue` SHALL take 10% of the base ECO from the assignee. While someone has asked to take over, the assignee SHALL be offered Keep and Hand over instead of giving back.

#### Scenario: Giving back in time is free

- **WHEN** an assignee gives back a taken task two days before its due date
- **THEN** it is open again, nobody holds it and their ECO is unchanged

#### Scenario: Giving back late costs 10%

- **WHEN** an assignee gives back an overdue Easy task (100 ECO)
- **THEN** 10 ECO comes off their balance, never below zero

### Requirement: Deadlines materialise on read

`materialiseTaskDeadlines(now)` SHALL run at the top of `GET /api/tasks`, the task list and task page loads and the Home load, and SHALL apply, each as its own conditional update with its event: a `taken` or `changes_requested` task past `due_at` becomes `overdue` and `went_overdue` is set; an `overdue` task 48 hours past `due_at` with no pending takeover is released to `open` and its assignee loses 10% of the base ECO; an `overdue` task whose takeover request is 24 hours old moves to the requester with a 7-day due date and the old assignee loses 10% of the base ECO. Running it twice in a row SHALL change nothing the second time. There SHALL be no scheduler.

#### Scenario: Overdue at the due date

- **WHEN** someone loads `/tasks` one minute after a taken task's due date
- **THEN** the task is overdue, `went_overdue` is set, and one `went_overdue` event exists

#### Scenario: Released after 48 hours

- **WHEN** an overdue Easy task with no takeover request is loaded 48 hours after its due date
- **THEN** it is open with no assignee, and the old assignee lost 10 ECO

#### Scenario: A pending takeover holds off the release

- **WHEN** someone asked to take over 40 hours after the due date and the task is loaded at 50 hours
- **THEN** the task is still overdue and held by the old assignee until the 24-hour answer window ends

#### Scenario: Materialising twice

- **WHEN** materialise runs twice at the same moment
- **THEN** the second run changes no row and writes no event or ledger entry

### Requirement: Takeover and hand-over

A member at Level 1 or above with `task.take`, who may take the task by "Who can work on it", is not the assignee and holds fewer than 3 tasks, SHALL be able to ask to take over an `overdue` task that has no pending request. The assignee SHALL then be able to keep it (`taken`, `due_at` = now + 3 days, request cleared) or hand it over (new assignee = requester, `taken`, `due_at` = now + 7 days, `bonus_earned` cleared, no penalty). Without an answer in 24 hours the takeover SHALL complete as a hand-over with the 10% penalty to the old assignee. If the requester's membership is no longer active when the hand-over or the timeout happens, the request SHALL be dropped instead and the task stays overdue with its assignee. Trial members SHALL see late tasks but SHALL NOT be able to ask.

#### Scenario: The assignee keeps it

- **WHEN** Lea asks to take over Jonas's overdue task and Jonas presses "Keep it for 3 more days"
- **THEN** Jonas holds it, it is taken with a due date 3 days from now, and Lea's request is gone

#### Scenario: The assignee hands it over

- **WHEN** Jonas presses "Hand it over to Lea"
- **THEN** Lea holds it with 7 days, and Jonas's ECO is unchanged

#### Scenario: The requester left in the meantime

- **WHEN** Lea's membership ended before the 24 hours ran out
- **THEN** the request is dropped, Jonas still holds the overdue task, and nobody is charged

#### Scenario: No answer in 24 hours

- **WHEN** Jonas does not answer and the task is loaded 24 hours after Lea's request
- **THEN** Lea holds it with 7 days and Jonas lost 10% of the base ECO

### Requirement: Cancel, reopen, archive, release

The creator SHALL be able to cancel their own task while it is open and nobody holds it. A viewer with `task.manage` (Steward, Admin) SHALL be able to cancel a task in any state but `done`, `cancelled` and `archived`; release a task someone holds (`taken`, `overdue`, `changes_requested`) back to `open` without penalty; reopen a `cancelled` task (to `open`); archive a `done` or `cancelled` task. Cancelling SHALL clear the assignee and any takeover request without penalty, and SHALL return the boosts held on the task to the people who gave them. Reopening SHALL NOT take returned boosts again. A `done` task SHALL never go back to open.

#### Scenario: A creator cancels an untaken task

- **WHEN** the creator cancels their open task that nobody took
- **THEN** it is cancelled and leaves For you

#### Scenario: A creator cannot cancel a taken task

- **WHEN** the creator tries to cancel a task Ana is doing
- **THEN** the server refuses and only a steward can cancel it

#### Scenario: A steward releases without penalty

- **WHEN** a steward releases a task Jonas holds
- **THEN** it is open again and Jonas's ECO is unchanged

#### Scenario: A boosted task is cancelled

- **WHEN** a steward cancels a task Ana boosted with 50 ECO
- **THEN** Ana has her 50 ECO back in the same step

### Requirement: Creating a task or a task with steps

`POST /api/tasks` SHALL require `task.create` (Member and up, active) and the creation rate limit, and SHALL accept either one task or 2 to 15 steps with a group title. Each task or step SHALL have a title of 4–100 characters, a Markdown description of 20–5000 characters, a "Done when" of 5–1000 characters, a size from `sizes.ts`, and a "Who can work on it" (default Everyone). Steps SHALL need Level 2 or Steward. Each step's "Starts after" SHALL name only earlier steps, so step 1 always starts at once and links cannot form a cycle. Each task SHALL copy its base ECO from its size at creation. A group's finishing bonus SHALL be fixed at creation as 10% of its steps' base ECO, rounded.

#### Scenario: A trial member cannot post

- **WHEN** a trial member sends a new task
- **THEN** the server returns 403 and the list shows them one line saying who can post

#### Scenario: Three steps, the last after both others

- **WHEN** a Level 2 member posts steps of 250, 100 and 100 ECO, step 3 starting after steps 1 and 2
- **THEN** one group with a 45 ECO bonus exists, steps 1 and 2 can be taken, and step 3 waits

#### Scenario: A forward link is refused

- **WHEN** step 2 says it starts after step 3
- **THEN** the server returns 400 and nothing is created

#### Scenario: A Level 1 member sends steps

- **WHEN** a Level 1 member who is not a steward sends two steps
- **THEN** the server returns 403

### Requirement: Editing a task

The creator SHALL be able to edit the title, description, "Done when", size and "Who can work on it" of their task while it is `open` and nobody holds it; a viewer with `task.manage` SHALL be able to edit those fields of any task that is not `done`, `cancelled` or `archived`, except that the size (and with it the base ECO) SHALL only change while the task is open and nobody holds it. Editing SHALL write an `edited` event.

#### Scenario: Size is locked once someone is on it

- **WHEN** a steward changes the size of a task Ana holds
- **THEN** the server refuses the size change

### Requirement: Membership exit releases held tasks

When a membership ends, every task the member holds (`taken`, `overdue`, `in_review`, `changes_requested`) SHALL go back to `open` without penalty, with a `released` event, before their balances are zeroed.

#### Scenario: Exit while holding a task

- **WHEN** a member holding a task in review exits
- **THEN** the task is open with no assignee and no penalty entry exists for them

