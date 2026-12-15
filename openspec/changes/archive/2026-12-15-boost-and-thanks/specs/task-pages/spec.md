## MODIFIED Requirements

### Requirement: The task list

`/tasks` SHALL require `task.view` (every active member, trial included) and replace the external Tasks link in the sidebar. It SHALL show a header with a New task button for those with `task.create`, or, for trial members, one line saying posting opens once they are a member. Its tabs SHALL be For you (the default), Mine (only when the viewer is doing or has posted something open), To review (only for a reviewer with something to review) and Done, each with a count. A task with steps SHALL show as one card listing its steps with their state and the total ECO plus "+N when all are done". A dismissible "How tasks work" card (pick a task, do it, show what you did) SHALL show until the viewer dismisses it in that browser. On a phone the tabs SHALL scroll sideways. The line under the tabs SHALL read "Every task pays ECO and XP. You can give ECO to others; XP raises your level."

#### Scenario: A trial member's view

- **WHEN** a trial member opens `/tasks`
- **THEN** they see For you and Done, no New task button, and the line about posting

#### Scenario: The help card is dismissed once

- **WHEN** a member presses "Got it" on the How tasks work card
- **THEN** it does not show again in that browser

#### Scenario: Empty tab

- **WHEN** a tab has nothing in it
- **THEN** it shows the design's empty line for that tab, e.g. "Nothing is free for you right now."

### Requirement: For you shows what you can take, then who is late

For you SHALL list the tasks the viewer can take now (boosted ones first, then newest first, steps of one task together as one card, which counts as boosted when a step the viewer can take is), then Running late (other people's overdue tasks, each with "Can I take over?" for those who may ask, and for trial members the line that Members can offer to take over), then Someone is on it (other people's tasks in progress, one line each).

#### Scenario: A late task under Running late

- **WHEN** Jonas's task is 2 days overdue and a Level 1 member opens For you
- **THEN** it shows under Running late with "Can I take over? →"

#### Scenario: A boosted task comes first

- **WHEN** an older free task has a 25 ECO boost and a newer one has none
- **THEN** the boosted one is listed first

### Requirement: Cards use everyday words and one reward figure

Cards SHALL show the state in everyday words (Free to take, You're on it, Someone is on it, N days overdue, Waiting for a check, Needs a few changes, Done, Cancelled, Waits for step N), the title, the description's first line, the size and "+N ECO" with XP only in the tooltip, time left or overdue, and who posted it. A boosted task SHALL also show "+N boosted", with the number of people when there is more than one, and a done one what the boost added and how many people said thanks.

#### Scenario: A card's reward

- **WHEN** an Easy task is listed
- **THEN** the card shows "Easy · +100 ECO" and the tooltip says "150 XP"

#### Scenario: A boosted card

- **WHEN** two people boosted an Easy task with 25 ECO each
- **THEN** the card shows "Easy · +100 ECO" and "+50 boosted by 2 people"

### Requirement: One action box for every situation

One `ActionBox` component SHALL render, from `availableActions` and the task, the design's cases with its copy: free and you can take it, not for your level yet, holding 3 already, someone else is on it, you're on it, yours and overdue, someone asked to take over yours, someone else's and overdue, overdue seen by a trial member, waiting for a check as reviewer, waiting for a check as the one who did it, needs a few changes, done (what was paid), cancelled, and the steward line (Edit, Release, Reopen, Approve anyway, Cancel, Archive) when it applies; Approve anyway is left off when the viewer can already press Looks good. Give back SHALL sit behind More. It SHALL show at most one dark button and one plain one. Under them, set apart by a line, SHALL be the Boost section whenever the viewer may boost, also when they cannot take the task. A done task SHALL offer Say thanks as the plain button.

#### Scenario: You're on it

- **WHEN** the assignee opens their taken task with 4 days left
- **THEN** the box says "4 days left", "Finish by <date> for 25 ECO more.", a dark "I'm done, here's what I did" button, and More reveals "I can't finish it"

#### Scenario: Done

- **WHEN** anyone opens a done task paid on time
- **THEN** the box lists For the task, Finished on time and Paid to <name> with ECO and XP

#### Scenario: Blocked, but you can still boost

- **WHEN** a member already doing 3 tasks, a member below the task's level, or a trial member looking at a late task opens the box
- **THEN** it says why they cannot take it and still offers Boost
