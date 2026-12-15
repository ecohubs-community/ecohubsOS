# member-thanks Specification

## Purpose

Thanking a member in public, with a note and some ECO if the sender likes: who may, the limits, where it shows, and how a steward hides one.

## Requirements
### Requirement: Saying thanks

A member with `eco.spend` SHALL be able to thank another member with a note of 1 to 280 characters (plain text, trimmed) and 0, 10, 25 or 50 ECO, through `POST /api/thanks`. The ECO SHALL leave the sender and reach the recipient in one transaction with the `thanks` row, as two ledger rows of kind `thanks` with that row as their source and no XP. With 0 ECO no ledger row SHALL be written. At most 10 thank-yous per person per hour SHALL be accepted.

#### Scenario: Thanks with ECO

- **WHEN** Ana with 410 ECO thanks Jonas with 25 ECO
- **THEN** Ana has 385, Jonas has 25 more, both ledger rows name the same thank-you, and nobody's XP changed

#### Scenario: A note on its own

- **WHEN** Ana thanks Jonas with 0 ECO
- **THEN** the thank-you is stored and no balance changes

#### Scenario: No note

- **WHEN** the note is empty or longer than 280 characters
- **THEN** the server refuses with 400 and nothing is stored

#### Scenario: The answer got lost

- **WHEN** the same thank-you is sent again with the same key
- **THEN** it answers as the first time, no ECO moves again and nothing is posted to Discord again

### Requirement: Limits on thanks

A thank-you SHALL be refused to yourself, to someone whose membership has ended or who does not exist, when it costs more than the sender's balance, and when it would bring the ECO the sender gave as thanks in the last 24 hours above 100. The sum SHALL be read in the transaction that stores the thank-you. A refusal SHALL store nothing.

#### Scenario: To yourself

- **WHEN** Ana sends a thank-you to herself
- **THEN** it is refused

#### Scenario: To someone who left

- **WHEN** Ana thanks a member whose membership has ended
- **THEN** it is refused

#### Scenario: Past the daily limit

- **WHEN** Ana gave 80 ECO as thanks in the last 24 hours and sends 25 more
- **THEN** it is refused, saying she can still give 20 ECO today

#### Scenario: Two at once

- **WHEN** Ana gave 50 ECO today and sends two thank-yous of 50 at the same time
- **THEN** one goes through and the other is refused

#### Scenario: Past the balance

- **WHEN** Ana has 10 ECO and sends 25
- **THEN** it is refused and she keeps 10 ECO

### Requirement: Thanks for a finished task

A done task SHALL offer "Say thanks to <name>" to everyone but the person who did it, unless that person has left. A thank-you that names a task SHALL be refused unless the task is done and the recipient is the one who did it.

#### Scenario: Someone else's task

- **WHEN** a thank-you to Jonas names a task Lea did
- **THEN** it is refused

### Requirement: The form says who will see it

The form SHALL open from a done task, a member's profile and Home, where it first asks who to thank from the listed members. Before sending it SHALL say that everyone in EcoHubs sees both names, the note and the amount, and that it shows on Home, on the recipient's profile and on Discord. It SHALL count the characters, show what the sender would have left, disable amounts past the balance or the day's limit, and name the amount on its button. On a phone it SHALL be a sheet from the bottom of the screen.

#### Scenario: With 25 ECO

- **WHEN** a member with 410 ECO picks 25
- **THEN** the form says they would have 385 left, names the 25 ECO among what everyone sees, and the button reads "Send thanks and 25 ECO"

#### Scenario: Without ECO

- **WHEN** None is picked
- **THEN** the form says that no ECO was added is visible too, and the button reads "Send thanks"

#### Scenario: From Home

- **WHEN** a member presses "Thank someone" on Home
- **THEN** the form asks who to thank, and sending stays off until someone is picked

### Requirement: Where thanks show

Home SHALL show the latest five thank-yous of the past 14 days with both names, the note, the task when there is one, the day, and the amount unless it is 0; with none it SHALL say so in one line. The recipient's profile SHALL show all of theirs, newest first. The membership card on Home SHALL show how many the member received. A done task's card and box SHALL say how many people thanked for it.

#### Scenario: Older than two weeks

- **WHEN** a thank-you is 15 days old
- **THEN** it is not on Home and still on the recipient's profile

#### Scenario: No ECO

- **WHEN** a thank-you carried 0 ECO
- **THEN** no amount is shown

### Requirement: Thanks on Discord

Each new thank-you SHALL be posted once to the Discord channel the task posts use, with both names, the note, the amount unless it is 0 and a link, with formatting marks escaped and no mention able to ping. A failed post SHALL NOT fail the thank-you.

#### Scenario: A note with @everyone

- **WHEN** a note contains "@everyone"
- **THEN** the message carries `allowed_mentions` with an empty `parse` list

### Requirement: Stewards can hide a note

A member with `thanks.hide` (Steward, Admin) SHALL see a Hide link on each thank-you, with one confirm step that says the ECO stays and that the Discord post has to be deleted there. Hiding SHALL record who and when, SHALL remove the thank-you from every list and count, and SHALL NOT move any ECO. Others SHALL get 403.

#### Scenario: Hidden

- **WHEN** a steward hides a thank-you of 25 ECO
- **THEN** it is gone from Home, the profile and the counts, the recipient keeps the 25 ECO, and the row names the steward and the time

#### Scenario: Hidden twice

- **WHEN** a second steward hides the same thank-you
- **THEN** the first steward's name and time stay

#### Scenario: A member tries

- **WHEN** a member who is not a steward calls the hide endpoint
- **THEN** it returns 403 and the note stays visible

