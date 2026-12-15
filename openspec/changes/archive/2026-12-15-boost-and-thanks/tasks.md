## 1. Schema and policy

- [x] 1.1 `drizzle/0009_boost_thanks.sql` with `task_boosts` and `thanks`, header and inspect queries as in 0008; check that 0009 is still free
- [x] 1.2 Both tables in `schema.ts`, the fixture DDL and `FIXTURE_TABLES`
- [x] 1.3 `policy.ts`: capabilities `eco.spend` and `thanks.hide`, `POLICY.boosts.amounts`, `POLICY.thanks`
- [x] 1.4 Tests: fixture drift guard passes; `policy.spec.ts` covers both capabilities per role and status; the migration applies twice on a copy of a database built from 0008 and matches `schema.ts`

## 2. Boosts on the server

- [x] 2.1 `availableActions` gains `boost` and `thank` (with `doerLeft` in its facts); `ACTION_STATES` and refusals in `service.ts`
- [x] 2.2 `$lib/server/tasks/boosts.ts`: `payBoostsTx`, `refundBoostsTx`, and the read of the boosts to show for a set of tasks (held while live, paid once done, none when cancelled)
- [x] 2.3 `boostTask` in `service.ts` (amount, key, spend, row, `boosted` event); `payTx` pays or refunds boosts; `cancelTask` refunds and records the sum
- [x] 2.4 `POST /api/tasks/[id]/boost`; the finished Discord post counts paid boosts
- [x] 2.5 Reads: `boostEco`, `boosterCount`, `thankedBy` on cards, boosters and the refunded sum on the detail, merged history lines, boosted first in For you
- [x] 2.6 Tests: `actions.spec.ts` (every state × role, the doer, the three blocked cases); `service.db.spec.ts` (paid in full on top, unchanged by lateness, moves with a takeover and a hand-over, stays through give back and release, refunded on cancel, giver who left, reopened, nobody to pay, a step's boost leaves the finishing bonus alone, own work refused, wrong amount, short balance, same key twice, same key with other content, no XP anywhere); route spec with two boosts at once; `discord.spec.ts`; `queries.db.spec.ts` (order, counts, history)

## 3. Thanks on the server

- [x] 3.1 `$lib/thanks.ts`: view type, `validateThanks`, the words the form and the cards share
- [x] 3.2 `$lib/server/thanks.ts`: `sendThanks`, `hideThanks`, `recentThanks`, `thanksReceivedBy`, `countThanksReceived`, `givingLimits`, the Discord message; `directory.ts` gains the names for the picker
- [x] 3.3 `POST /api/thanks` with its rate limit, `POST /api/thanks/[id]/hide`
- [x] 3.4 Tests: `thanks.db.spec.ts` (two ledger rows with one source, 0 ECO, yourself, someone who left, unknown person, standby, over the cap, cap after 24 hours, past the balance, task not done, task by someone else, same key twice, no XP, a failed insert rolls back, hide once and twice, hidden rows out of every read); route specs (401, 403 for a member hiding, 400, 429, two at once past the cap and past the balance, Discord called once with an escaped note, not called on a repeat)

## 4. Boost screens

- [x] 4.1 `boostedBy` and the card lines in `words.ts`
- [x] 4.2 `situation.ts`: done box rows and total with boosts, Say thanks, the cancelled line
- [x] 4.3 `BoostSection.svelte` in `ActionBox.svelte`; `boost` and `thank` in the task page's `run`
- [x] 4.4 Task page chip and meta line; `TaskCardLink.svelte` and `GroupCardView.svelte`
- [x] 4.5 Tests: `situation.spec.ts`, a `words.ts` spec for the new helpers, `ActionBox.svelte.spec.ts` (pick, left after, send, unaffordable amounts, too little ECO, shown in the blocked cases, not for the doer)

## 5. Thanks screens

- [x] 5.1 `ThanksForm.svelte` (dialog, sheet on a phone, person picker when nobody is given)
- [x] 5.2 `ThanksCard.svelte` with the steward's Hide step
- [x] 5.3 Home: the strip, "Thank someone", "Thanks received"
- [x] 5.4 Profile: the button, the Thanks card, the points line
- [x] 5.5 Done box opens the form
- [x] 5.6 Tests: `ThanksForm.svelte.spec.ts` (what everyone sees with and without ECO, amounts past balance or limit, counter, refusal shown, picker, same key on a retry), `ThanksCard.svelte.spec.ts` (no amount at 0, Hide only for stewards, confirm step)

## 6. Verify

- [x] 6.1 Playwright task flow: boost a step before it is taken, see it in the done box, say thanks, see it on Home; `scripts/e2e-tasks-setup.ts` seeds ECO
- [x] 6.2 `pnpm check`, `pnpm lint` on the touched files, `pnpm test:unit -- --run`, `E2E_TASKS=1 pnpm test:e2e`
- [x] 6.3 Desktop and phone widths in a browser: list, task page cases, form, Home, profile
