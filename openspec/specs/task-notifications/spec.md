# task-notifications Specification

## Purpose

How members hear that a task needs them: to-do items on Home and the Tasks count in the sidebar, worked out by the server from the same rules, and Discord posts for new and finished tasks that never ping anyone.
## Requirements
### Requirement: To-do items on Home

Home SHALL list, from the task board: a task waiting for your review (for each task the viewer may review; urgent once it has waited more than 3 days), changes requested on your task, someone asking to take over your overdue task (urgent), and your task is overdue (urgent). Each SHALL link to the task page. Nothing SHALL be stored: an item disappears once the task says it is handled.

#### Scenario: A proof waiting four days

- **WHEN** a steward opens Home and a task has waited 4 days for a check
- **THEN** it shows as an urgent to-do "Check what Jonas did" linking to the task

#### Scenario: A takeover request

- **WHEN** Lea asks to take over Jonas's overdue task
- **THEN** Jonas's Home shows an urgent to-do saying Lea asked to take over, with the answer deadline

### Requirement: Sidebar count

The sidebar's Tasks entry SHALL show the number of task to-dos the viewer has (the same items as Home), refreshed on every page change.

#### Scenario: Count after reviewing

- **WHEN** a reviewer approves the only task waiting for them and goes back to the list
- **THEN** the Tasks count no longer includes it

### Requirement: Discord posts for new and finished tasks

The system SHALL post to Discord once for each new task (one post for a task with steps) and once for each finished task, with its title, reward and a link, to the news channel the other OS posts use. The ECO in the finished post SHALL include the boosts that were paid. A failed post SHALL never fail the action.

#### Scenario: A new task

- **WHEN** a member posts "Draft the January newsletter"
- **THEN** one Discord message names it, its reward, and links to its page

#### Scenario: A boosted task is finished

- **WHEN** a 100 ECO task with a 50 ECO boost is approved without the on-time bonus
- **THEN** the post says the doer earned 150 ECO

### Requirement: Discord posts never ping anyone

Every message `sendDiscordMessage` sends SHALL include `allowed_mentions: {"parse": []}`, so a title or note containing `@everyone`, `@here` or a user mention pings nobody.

#### Scenario: A title with @everyone

- **WHEN** a task titled "@everyone help with the site" is posted
- **THEN** the request body to Discord carries `allowed_mentions` with an empty `parse` list

