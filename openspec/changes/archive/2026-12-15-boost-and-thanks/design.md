## Context

The plan ("Moving tasks from Puckstack into ecohubsOS", Boost and thanks, decided 14 Dec 2026) and the design canvas are the sources. This branch stacks on `feat/tasks`, which already prepared: ledger kinds `boost`, `boost_payout`, `boost_refund` and `thanks` in `schema.ts`; `taskPayout({ …, boosts })`, which adds boosts after the XP is worked out; `spendTx`, which takes ECO with a conditional update and rolls the caller back when the balance is short.

Today `payTx`, the done box and `announceFinished` all call `taskPayout` without boosts, so each has to be given them.

## Goals / Non-Goals

**Goals:** two ways to give ECO that can never create it, lose it or touch XP; limits that hold when two requests arrive at once; a member who is not tech-savvy can see what they are about to give and who will see it.

**Non-Goals:** taking a boost back, showing a hidden note again, deleting Discord posts, notifications beyond the Discord post.

## Decisions

### D1. Schema (`drizzle/0009_boost_thanks.sql`)

The repo's migration style: header with `-bail`, `BEGIN TRANSACTION`, `IF NOT EXISTS`, inspect queries, not in `_journal.json`. Re-runnable.

- `task_boosts`: id, task_id → tasks (CASCADE), user_id → user (SET NULL), eco, created_at, paid_at, refunded_at. Index (task_id).
- `thanks`: id, from_user_id → user (SET NULL), to_user_id → user (SET NULL), eco (0 allowed), note, task_id → tasks (SET NULL), hidden_by → user (SET NULL), hidden_at, created_at. Indexes (created_at), (to_user_id, created_at), (from_user_id, created_at), (task_id).

A boost is **held** while `paid_at` and `refunded_at` are both null. `user` SET NULL as everywhere on the board, so history survives a deleted account.

### D2. Ledger rows

| What | Kind | Who | Source |
| --- | --- | --- | --- |
| Boost placed | `boost`, −eco | giver | `{ type: 'task_boost', id }` |
| Boost paid | `boost_payout`, +eco | doer | the same boost row |
| Boost returned | `boost_refund`, +eco | giver | the same boost row |
| Thanks | `thanks`, −eco | sender | `{ type: 'thanks', id }` |
| Thanks | `thanks`, +eco | recipient | the same thanks row |

One `boost_payout` per boost rather than one sum per task: the ledger's unique index then makes it impossible to pay one boost to one person twice, and the sum of the three kinds over one source says what happened to it. A 0 ECO thank-you writes no ledger row. The ledger's `reason` names the people and the task but never quotes the note, so hiding a note hides every copy in the app. No row carries XP, so promotion never runs.

Paying and refunding both claim the boosts first with one conditional update (`SET paid_at = now WHERE task_id = ? AND paid_at IS NULL AND refunded_at IS NULL RETURNING`), in the same transaction as the approval or cancel, so a boost is settled once.

### D3. Who may boost: `boost` in `availableActions`

`boost` is listed when the task is open, taken, overdue or changes requested (the board's "in progress"), the viewer is not its assignee, and the viewer holds `eco.spend`. Level, "Who can work on it" and the 3-task limit do not matter, so the three blocked cases still offer it. A task waiting for a check is not on offer: the work is already in, and the design draws no Boost there. The person who posted a task may boost it. Amounts outside 25, 50 and 100 are a 400. Outside those states the refusal is a 409 that says the task can no longer be boosted, because the board's usual "Someone else just changed this task" would be wrong for a task that simply waits for a check.

A member may boost a task and later take it, or take it over. The boost goes to whoever finishes, themselves included: no ECO is created, and refusing would need a rule members would have to learn.

### D4. Cancel, reopen, exits, and approvals nobody can be paid for

- **Cancel**: each held boost goes back to its giver (standby included). A boost whose giver has left, or whose account is gone, stays held. The `cancelled` event records the ECO returned, which the cancelled box quotes.
- **Reopen**: refunded boosts stay refunded; the task comes back without them and people can boost it again. Boosts still held (from people who left) count again. Rejected: taking the ECO again from everyone who had boosted, because they may have spent it and did not ask for it.
- **Giver leaves**: nothing happens to the boost. `zeroBalancesTx` zeroes what is left in their balance only.
- **Approved with nobody to pay** (an imported task with no assignee, or an assignee whose membership ended): the held boosts are refunded as on a cancel. Rejected: leaving them held, which would lose the givers' ECO on a task that can never be reopened.

### D5. Sending thanks

`sendThanks(fromId, raw, now)` runs one transaction: read the sender (status and role, from the database, through `can('eco.spend')`), the recipient, the task when one is named, the ECO sent in the last 24 hours, then insert the row and move the ECO with `spendTx` and `creditTx`. The cap is a sum inside that transaction, and better-sqlite3 transactions are synchronous, so two requests at once are read one after the other.

- **A day is the last 24 hours**, like the steward reward cap (`xpGrantedSince`) and contact requests. A UTC calendar day would reset at 1 or 2 in the morning for most members and allow 200 ECO within minutes around it.
- **Standby** recipients can be thanked: the rule is "not someone who has left". Their profile is not open to others, so in practice this is the doer of a done task.
- **With a task**: `thank` joins `availableActions` (task done, has an assignee who has not left, and that is not the viewer; "has left" is a new fact, `doerLeft`, that the service and the card query both fill in). The server checks it again and that the recipient is that task's assignee, so a thank-you cannot claim a task the person did not do.
- **More than once** for the same task is allowed; the daily cap is the limit.
- **Rate limit**: 10 thank-yous per hour per person. A 0 ECO thank-you costs nothing and posts to Discord, so the daily cap alone would not stop a flood.
- Thanks do not count as participation for the inactivity timers: one free note would otherwise keep a membership alive.

### D6. A lost connection must not pay twice

Both forms send a `key`, a UUID made in the browser and used as the row's id. The thanks form keeps one key for as long as it is open. The Boost section keeps one key per amount until a boost of that amount went through, so picking another amount after a lost answer is a new boost and pressing the same one again is not. If the answer is lost and the person presses the button again, the server finds the row and answers as it did the first time: no second spend, no second Discord post. A boost's key is looked up before the action is checked, because the work may have been sent in since, and "can't be boosted" would read as if the ECO had not been taken. The same key with other content is refused with 409. Without a valid key the server makes one. Rejected: only disabling the button while sending, which does not cover a phone that lost its signal after the server committed.

### D7. Where thanks show

`$lib/server/thanks.ts` has `recentThanks(now)`, `thanksReceivedBy(userId)`, `countThanksReceived(userId)` and `givingLimits(userId, now)` → `{ eco, leftToday }`. Times are stored in whole seconds, so lists sort by time and then by row order. All reads leave hidden rows out, the "Thanks received" count and "Thanked by 2 people" included; there, a sender whose account is gone still counts. Names of people who left still show, as everywhere on the board; a deleted account reads "A former member".

- **Home**: the strip always shows, with one line when there is nothing from the past 14 days. "Thank someone" opens the same form with a "Who do you want to thank?" `Select` of the listed members first (name, role and place, read with the page; `Select` already stops Escape from closing what is around it). The canvas draws the link but not this step. Rejected: sending people to the members list to find the button on a profile, which hides the task behind a second page.
- **Profile**: a "Say thanks" button beside the name, and a Thanks card in the left column, newest five with "Show all". Your own profile has no button.
- **Done box**: "Say thanks to Jonas" as the plain button, and "Thanked by 2 people" under it.
- **Discord**: one post in the news channel, like task posts. `plain()` escapes the names, the note and the title, and every message carries an empty `allowed_mentions`. It links to the task, or to the recipient's profile.

The profile's small print says points are "Earned through tasks, the Wayfinder videos and rewards from stewards", which is no longer true of ECO, so it gains a sentence.

### D8. Hiding a note

`POST /api/thanks/[id]/hide` needs `thanks.hide` (Steward, Admin), a new capability because the refusal message names what is refused and `task.manage` would say "Managing tasks". It sets `hidden_by` and `hidden_at` where `hidden_at IS NULL`; those two columns are the record, and the server log gets a line with the ids. Hiding twice is a no-op that keeps the first steward's name. The ECO stays where it went.

There is no undo, so the link opens one confirm step, which also says: "The post on Discord stays. Delete it there too if it needs to go." Rejected: posting a "this was hidden" message, which would point everyone at the note.

### D9. Screens

`BoostSection.svelte` sits inside `ActionBox` under a top border, drawn when `boost` is in the task's actions. It is hidden, not removed, while a step such as Cancel is open, so it keeps the key of a boost whose answer was lost. Two presses: pick an amount, then Boost. Amounts the balance does not cover are disabled; with less than 25 ECO the pills are replaced by one line that says so, rather than three dead buttons. It reuses the box's `onaction`, so errors, the toast and the refresh are the page's.

`ThanksForm.svelte` is a native `<dialog>` opened with `showModal()`, which brings the focus trap, Escape and the inert page for free; on a phone it is a full-width sheet from the bottom. Pressing beside it does not close it, so a note is not lost by a slip. Rejected: the hand-made `role="dialog"` pattern of the older apps, which has none of that.

The form closes as soon as the thank-you went through and refreshes the page after, so a failed refresh never reads as a failed thank-you.

The done box lists up to three givers by first name, then "5 people". A deleted account reads "A former member" and is never shortened.

The done box's button is plain in the design, so `ActionBox` no longer turns a lone secondary button dark in the `done` case.

Boosters are named with one helper in `words.ts`: "Ana P. and Tomás L., 25 ECO each" when the amounts match, else "Ana P. (50 ECO) and Tomás L. (25 ECO)". One person's boosts are added up. History merges boosts placed one after another on the same day into one line with the same helper.

**For you order**: a card comes first when a task on it that the viewer can take has a held boost; newest first within each half. Rejected: sorting by amount, which would turn it into an auction.

### D10. Testing

Rules, words and the situation table are unit-tested. The service and reads run against `createTestDb()` and assert on rows, balances and ledger entries, including that every `boost*` and `thanks` row has 0 XP. "Two at once" is tested through the route handlers with `Promise.all`. Components run in real Chromium. The Playwright task flow gains a boost and a thank-you, with Discord blank as before.

## Risks / Trade-offs

- [A second server process] → the balance is a conditional update and SQLite serialises writers; a transaction that read before another process wrote fails as a whole, so nothing is taken and the member can retry.
- [A note is already on Discord when a steward hides it] → said in the confirm step.
- [A boost held forever when its giver left and the task stays cancelled] → that ECO would have been zeroed with their balance anyway.
- [Long-lived branch] → stacked on `feat/tasks`; rebase when it moves.

## Migration Plan

After `0007_ledger.sql` and `0008_tasks.sql`, and before merging: `sqlite3 -bail "$PROD_DB" < drizzle/0009_boost_thanks.sql`. Rollback: revert the merge; the two tables can stay, nothing else reads them. Boosts held at that moment would no longer be paid or refunded, so cancel or finish boosted tasks first, or return them by hand from `task_boosts`.

## Open Questions

None blocking.
