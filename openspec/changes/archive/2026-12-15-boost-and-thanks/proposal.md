## Why

ECO has no use inside EcoHubs yet: members earn it and it sits there. This change gives it two uses that cost EcoHubs nothing, because both only move ECO that already exists from one member to another. A member can **boost a task** they want done, or **thank someone** for what they did. Neither creates ECO and neither touches XP, so levels can still only be earned by doing work.

This PR must not merge before cutover. It stacks on `feat/tasks` (PR #26), which stacks on `feat/ledger` (PR #25), and it needs `0009_boost_thanks.sql` applied first. A merge to `main` deploys within a minute.

## What Changes

- New tables `task_boosts` and `thanks` in `drizzle/0009_boost_thanks.sql`, also in the test fixture's DDL and `FIXTURE_TABLES`.
- Capability `eco.spend`: every active member, trial members included. Capability `thanks.hide`: stewards and admins. The amounts and limits live in `POLICY`.
- **Boost a task**: 25, 50 or 100 ECO on any task that is open or in progress, except one you are doing. The ECO leaves your balance at once and is held on the task. On approval the person who did it gets every boost in full on top of the reward. On cancel each boost goes back to its giver, unless they have left.
  - `POST /api/tasks/[id]/boost`, a new `boost` action in `availableActions`, and a quieter Boost section under the main button in `ActionBox`.
  - Cards show "+50 boosted", the task page names who boosted, and For you puts boosted tasks first.
- **Thank someone**: a note of up to 280 characters plus 0, 10, 25 or 50 ECO, from a done task, a member's profile or Home. Refused to yourself, to someone who has left, past your balance, or past 100 ECO sent in a day.
  - `POST /api/thanks`, and `POST /api/thanks/[id]/hide` for stewards.
  - Every thank-you is public, and the form says so before sending: on Home (latest five from the past 14 days), on the recipient's profile, and in the Discord channel the task posts use.
  - The membership card on Home gains "Thanks received".
- The "finished" Discord post and the done box now include boosts in what was paid.

## Left out on purpose

What the plan or the design shows that this change does not build, and why:

- **Taking a boost back**: the plan says the ECO is held until the task is approved or cancelled. Letting people pull it out would let a doer count on ECO that then disappears.
- **Deleting the Discord post when a steward hides a note**: the decided table has no column for the Discord message id, and the bot's send helper does not return one. The hide step tells the steward the Discord post stays and has to be deleted there.
- **Showing a hidden note again**: the plan has no undo, so the Hide step asks once before it happens.
- **The "+50 boosted" line in Running late and Someone is on it**: the canvas draws those two lists as one short line per task, without rewards.
- **A separate phone layout for cards** ("Medium · +50 boosted · Ana P."): the shipped task card uses one layout for both widths, so the boost line goes where that card shows the reward.
- **The "You can give ECO to others" line under the tabs**: the archived task board design says it was held back for this PR, but the page already shows it. Only the spec is corrected.

## Capabilities

### New Capabilities

- `task-boosts`: who may boost what, how the ECO is held, paid out and refunded, and where boosts show.
- `member-thanks`: sending a thank-you, its limits, where it shows, and hiding one.

### Modified Capabilities

- `task-payouts`: the approval also pays the boosts, each as its own ledger credit.
- `task-lifecycle`: cancelling refunds boosts.
- `task-pages`: the line under the tabs, the order of For you, the boost line on cards, the Boost section and Say thanks in the action box.
- `task-notifications`: the "finished" Discord post counts boosts.

## Impact

- Schema: `drizzle/0009_boost_thanks.sql`, `schema.ts`, fixture DDL and `FIXTURE_TABLES`.
- Server: `$lib/server/tasks/boosts.ts` (new), `service.ts`, `queries.ts`, `discord.ts`, `$lib/server/thanks.ts` (new), `rateLimit.ts`. The ledger is used as it is.
- Isomorphic: `policy.ts`, `$lib/tasks/actions.ts`, `situation.ts`, `view.ts`, `words.ts`, `$lib/thanks.ts` (new).
- Routes: `/api/tasks/[id]/[action]` (boost), `/api/thanks`, `/api/thanks/[id]/hide`, the loads of Home, the task page and the member profile.
- Client: `ActionBox.svelte`, `BoostSection.svelte`, `ThanksForm.svelte`, `ThanksCard.svelte`, the task cards, Home, the member profile.
- Deploy: apply `0009_boost_thanks.sql` before merging, after #25 and #26.
