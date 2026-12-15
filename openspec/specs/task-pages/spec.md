# task-pages Specification

## Purpose

The three task pages: the list (For you, Mine, To review, Done, and the month's board), one task with its single action box, and the create and edit form. Copy follows the design canvas.
## Requirements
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

### Requirement: This month

A This month panel SHALL list the five members with the most XP earned this calendar month from `task_reward`, `group_bonus`, `grant` and `video` ledger entries, plus the viewer's own line when they are not among them. On a phone it SHALL move below the tasks and show the top three.

#### Scenario: Imports do not count

- **WHEN** a member's only XP this month is an `import` entry
- **THEN** they are not on the board

### Requirement: The task page

`/tasks/[id]` SHALL show the title, state, size and reward, who posted it and who can work on it, the description (rendered Markdown, safe when rendered on the server: raw HTML shown as text, only http(s), mailto and same-site links), Done when, the work sent in (text, links, photos), the reviews, comments with a box to add one, and a short history. Beside it SHALL be the action box and, for a step, the other steps of the task with this one highlighted.

#### Scenario: A step's page

- **WHEN** a viewer opens step 2 of 3
- **THEN** a panel lists all three steps with their state and marks step 2 as "This one"

#### Scenario: Unsafe Markdown in a description

- **WHEN** a description holds `<script>`, an `<img onerror>` or a `javascript:` link, and someone opens the task by its link
- **THEN** the page loads, the HTML shows as text and the link shows as plain text

### Requirement: One action box for every situation

One `ActionBox` component SHALL render, from `availableActions` and the task, the design's cases with its copy: free and you can take it, not for your level yet, holding 3 already, someone else is on it, you're on it, yours and overdue, someone asked to take over yours, someone else's and overdue, overdue seen by a trial member, waiting for a check as reviewer, waiting for a check as the one who did it, needs a few changes, done (what was paid), cancelled, and the steward line (Edit, Release, Reopen, Approve anyway, Cancel, Archive) when it applies; Approve anyway is left off when the viewer can already press Looks good. Give back SHALL sit behind More. It SHALL show at most one dark button and one plain one. Under them, set apart by a line, SHALL be the Boost section whenever the viewer may boost, also when they cannot take the task. A done task SHALL offer Say thanks as the plain button.

#### Scenario: You're on it

- **WHEN** the assignee opens their taken task with 4 days left
- **THEN** the box says "4 days left", "Finish by <date> for 25 ECO more.", a dark "I'm done, here's what I did" button, and More reveals "I can't finish it"

#### Scenario: Done on Puckstack

- **WHEN** anyone opens an imported done task whose recorded payment differs from the worked-out one
- **THEN** the box lists For the task, Adjusted on Puckstack and Paid to <name> with the recorded ECO and the XP that ECO gives

#### Scenario: Done

- **WHEN** anyone opens a done task paid on time
- **THEN** the box lists For the task, Finished on time and Paid to <name> with ECO and XP

#### Scenario: Blocked, but you can still boost

- **WHEN** a member already doing 3 tasks, a member below the task's level, or a trial member looking at a late task opens the box
- **THEN** it says why they cannot take it and still offers Boost

### Requirement: Sending your work from a phone

"I'm done, here's what I did" SHALL open a form titled "Here's what I did" with a "What did you do?" box, Take a photo, From your photos and A link, and a note that photos are made smaller and their location removed. On a phone the Send it in button SHALL stay fixed at the bottom of the screen.

#### Scenario: Sending from a phone

- **WHEN** an assignee at 375 px wide adds a photo and text
- **THEN** each photo shows while it uploads, and Send it in stays at the bottom of the screen

### Requirement: The create and edit form

`/tasks/new` SHALL offer Title, What needs doing (a text box with Bold, List and Link buttons), Done when and Size (`Select.svelte` with the four sizes from `sizes.ts`, no default), Who can work on it under More options (default Everyone, each option with how many people qualify today, an option nobody qualifies for disabled), and "+ Add a step" for Level 2 members and stewards. With two or more steps it SHALL show the title of the whole task (prefilled from step 1), numbered step cards that can be reordered, opened and removed, and "Starts after" as checkbox pills naming earlier steps (default the step before). Removing down to one step SHALL turn it back into a single task. A What it pays panel SHALL show the reward, the on-time and late amounts, and for steps each step, the finishing bonus and its split. `/tasks/[id]/edit` SHALL use the same fields for one task.

#### Scenario: Pick a size

- **WHEN** someone sends the form without a size
- **THEN** the Size field says "Pick a size. It sets what the task pays." and nothing is sent

#### Scenario: Reordering drops forward links

- **WHEN** step 3 starts after step 2 and step 3 is moved above step 2
- **THEN** the link is dropped, because a step can only start after earlier ones

### Requirement: Old Puckstack links keep working

`/tasks/legacy/[puckstackId]` SHALL redirect to the task whose `legacy_puckstack_id` matches, or to step 1 of the group whose `legacy_puckstack_id` matches, and SHALL return 404 otherwise.

#### Scenario: An old quest link

- **WHEN** someone opens `/tasks/legacy/<quest id>`
- **THEN** they land on step 1 of the imported task with steps

### Requirement: Level names

The header pill and the level wording SHALL show the level name with the number: 0 Newcomer, 1 Contributor, 2 Experienced, 3 Established, 4 and up Long-standing, from one function in `policy.ts`.

#### Scenario: The header at Level 2

- **WHEN** a Level 2 member looks at the header
- **THEN** the pill reads "Level 2 · Experienced"

