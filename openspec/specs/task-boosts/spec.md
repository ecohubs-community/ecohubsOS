# task-boosts Specification

## Purpose

Putting some of your own ECO on a task for whoever finishes it: who may, where the ECO is held, and when it is paid or goes back.

## Requirements
### Requirement: Who can boost which task

A member with `eco.spend` (every active member, trial included) SHALL be able to boost a task that is open, taken, overdue or has changes requested, unless they are the one doing it. Level, "Who can work on it", the 3-task limit and having posted the task SHALL NOT matter. `boost` SHALL be one of the actions `availableActions` returns, and `POST /api/tasks/[id]/boost` SHALL refuse when it is not listed. The amount SHALL be 25, 50 or 100 ECO.

#### Scenario: A task above your level

- **WHEN** a Level 0 trial member opens a task for Experienced Members
- **THEN** they can boost it although they cannot take it

#### Scenario: Your own work

- **WHEN** the person doing a task sends a boost for it
- **THEN** the server refuses with 403 and their ECO is unchanged

#### Scenario: Waiting for a check

- **WHEN** someone boosts a task whose work is waiting for a check, or a done or cancelled one
- **THEN** the server refuses with 409

#### Scenario: Another amount

- **WHEN** a boost of 30 ECO is sent
- **THEN** the server refuses with 400

### Requirement: Boosted ECO is held on the task

A boost SHALL take the ECO from the giver at once with the ledger's `spend` (kind `boost`, sourced from the `task_boosts` row) in the same transaction as that row and a `boosted` history entry. A balance that does not cover it SHALL refuse the boost and write nothing. Several people, and one person several times, SHALL be able to boost the same task.

#### Scenario: Placing a boost

- **WHEN** Ana with 410 ECO boosts a task with 50
- **THEN** her balance is 360, the task holds 50, and her XP is unchanged

#### Scenario: Two boosts at once

- **WHEN** a member with 100 ECO sends two boosts of 100 at the same time
- **THEN** one goes through, the other is refused, and their balance is 0

#### Scenario: The answer got lost

- **WHEN** the same boost is sent again with the same key
- **THEN** it answers as the first time and no ECO is taken again

#### Scenario: The answer got lost and the work was sent in since

- **WHEN** the same boost is sent again with the same key while the task waits for a check
- **THEN** it still answers as the first time and no ECO is taken again

### Requirement: Boosts are paid to whoever finishes

On approval every boost held on the task SHALL be paid in full to the assignee, each as one `boost_payout` credit with no XP, in the approval's transaction. Being late SHALL NOT lower a boost. A takeover, hand-over, give-back or release SHALL leave boosts on the task. A step's boosts SHALL be paid with that step and SHALL NOT change the finishing bonus.

#### Scenario: On top of the reward

- **WHEN** a 100 ECO task with boosts of 25 and 25, finished on time, is approved
- **THEN** the doer gets 175 ECO and 188 XP

#### Scenario: Late

- **WHEN** a 100 ECO task with a 50 ECO boost that went overdue is approved
- **THEN** the doer gets 90 ECO for the task and 50 from the boost, with 135 XP

#### Scenario: Taken over

- **WHEN** Lea takes over a boosted task from Jonas and finishes it
- **THEN** Lea gets the boosts and Jonas gets none of them

#### Scenario: Nobody to pay

- **WHEN** a boosted task is approved and its assignee's membership has ended, or it has no assignee
- **THEN** the boosts go back to the people who gave them

### Requirement: Cancelling returns boosts

Cancelling a task SHALL return every held boost to its giver as a `boost_refund` credit, in the cancel's transaction, except a boost whose giver has left, which SHALL stay on the task. Reopening SHALL NOT take returned boosts again.

#### Scenario: Refund

- **WHEN** a steward cancels a task with boosts of 25 from Ana and 50 from Tomás
- **THEN** Ana gets 25 back and Tomás 50, and neither gains XP

#### Scenario: A giver who left

- **WHEN** Ana's membership ended after she boosted the task, and the task is cancelled
- **THEN** Ana's balance stays 0 and her boost stays on the task

#### Scenario: Reopened

- **WHEN** that task is reopened, finished and approved
- **THEN** Ana's boost is paid to the doer and Tomás's returned boost is not

### Requirement: Boosting takes two presses

The action box SHALL show a Boost section under its main button whenever the viewer may boost: their balance, the three amounts, then, once one is picked, what they would have left and a Boost button. An amount the balance does not cover SHALL be disabled. With less than the smallest amount it SHALL say so in one line and show no amounts.

#### Scenario: Pick, then boost

- **WHEN** a member with 410 ECO presses +50
- **THEN** the box says "360 ECO left after" and shows a Boost button, and nothing has been sent yet

#### Scenario: Not enough for any boost

- **WHEN** a member with 10 ECO opens an open task
- **THEN** the section says the smallest boost is 25 ECO and shows no amounts

### Requirement: Boosts are visible

The task page SHALL show the boosted amount beside the reward and name who boosted with how much, and its history SHALL list the boosts. The done box SHALL list the boosts that were paid with the names of the givers and include them in the total. The cancelled box SHALL say how much ECO went back when any did.

#### Scenario: Two people with the same amount

- **WHEN** Ana P. and Tomás L. each boosted 25
- **THEN** the page says "Boosted by Ana P. and Tomás L., 25 ECO each"

#### Scenario: Done

- **WHEN** a 100 ECO task finished on time with those boosts is done
- **THEN** the box lists "Boosted by Ana and Tomás +50 ECO" and "Paid to Jonas 175 ECO · 188 XP"

