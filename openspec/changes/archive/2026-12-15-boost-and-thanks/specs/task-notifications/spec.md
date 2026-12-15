## MODIFIED Requirements

### Requirement: Discord posts for new and finished tasks

The system SHALL post to Discord once for each new task (one post for a task with steps) and once for each finished task, with its title, reward and a link, to the news channel the other OS posts use. The ECO in the finished post SHALL include the boosts that were paid. A failed post SHALL never fail the action.

#### Scenario: A new task

- **WHEN** a member posts "Draft the January newsletter"
- **THEN** one Discord message names it, its reward, and links to its page

#### Scenario: A boosted task is finished

- **WHEN** a 100 ECO task with a 50 ECO boost is approved without the on-time bonus
- **THEN** the post says the doer earned 150 ECO
