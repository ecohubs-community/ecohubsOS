## Context

PR 1 of the task-board move. The create form (PR 3) uses a designed select twice: Size (four options, each with a description and a reward) and Who can work on it (five options, each with a description and a head count, some disabled when nobody qualifies). The canvas frames "SizeSelect" and "CreateForm" draw it: closed with nothing picked, closed with a choice, keyboard focus, error, and open with a hovered option, a keyboard-highlighted option and a checked chosen option.

ecohubsOS has no listbox component today. Forms use native `<select class="field">`. The rewards page has a member search combobox, which is a different pattern (it filters as you type) and stays untouched.

XP for grants is `xpFromEco` in `$lib/server/rewards.ts` (×1.5, rounded half up, clamped at 0). It sits behind `$lib/server`, so a client-side sizes table cannot import it.

## Goals / Non-Goals

**Goals:**

- One generic, accessible single-choice select that matches the drawn states with the app's tokens.
- One isomorphic sizes table whose XP cannot drift from grants.
- OpenSpec set up so later PRs write changes the same way.

**Non-Goals:**

- Using either one anywhere (PR 3).
- Search/filter inside the list, multi-select, option groups.
- Replacing native `<select>` elsewhere in the app.

## Decisions

**ARIA pattern: select-only combobox, not a menu button with a focused listbox.** The WAI-ARIA Authoring Practices "select-only combobox" keeps DOM focus on the trigger and moves a highlight with `aria-activedescendant`. Alternative: move focus into the listbox (`tabindex` on options). Rejected: it needs focus restoring on every close path and gives no keyboard use while closed (type-ahead and arrows on the closed button work in the chosen pattern, as on a native select). The trigger is a `<button role="combobox">` so it is focusable and disableable natively; Space and Enter clicks are handled in `keydown` (with `preventDefault`) so they don't double-fire as clicks.

**Tab and Escape close without choosing.** The APG lets Tab commit the highlighted option. Rejected for this audience: a member who arrows past an option and tabs away would change what a task pays without meaning to. Enter, Space, Alt+Up and a click are the only ways to choose.

**Label, hint and error live inside the component.** Passing them in as props (`label`, `hint`, `error`) means `aria-labelledby` and `aria-describedby` are always wired, and every form gets the same markup as the canvas (`.label`-style 15px semibold label, 13px muted hint, 13.5px rose error). Alternative: the parent renders the label and passes an id. Rejected: easy to get wrong, and each form would restyle it.

**Option shape `{ value, label, description?, detail?, disabled? }`, values are strings.** `detail` is the right-hand text ("250 ECO · 375 XP", "34 people"), already formatted by the caller, so the component knows nothing about ECO. Generic over the value type (`T extends string`) so `bind:value` on a `TaskSize` stays typed. The type is exported from a `<script module>` block in the component.

**`compact` for the closed button.** The canvas shows Size closed with description and reward, but Who can work on it closed with the name only (its explanation sits in the hint below). One boolean covers both.

**Ids from `$props.id()`.** Svelte 5's `$props.id()` gives a per-instance id that is stable across SSR and hydration, used for the label, list, options, hint and error.

**Popup positioned with CSS, closed on outside pointerdown.** The list is `position: absolute` under the button inside a `relative` wrapper (as on the canvas), `z-index` above form content, `max-height` with scroll, and the highlighted option is scrolled into view with `scrollIntoView({ block: 'nearest' })`. A `pointerdown` listener on `window`, added by an attachment on the wrapper, closes it when the press lands outside the wrapper, and a `focusout` that leaves the wrapper closes it too (Safari does not focus a clicked button, so neither covers every case alone). Options are not focusable; the list cancels `mousedown` so a click on an option never takes focus off the button. Alternative: a portal or the Popover API to escape `overflow: hidden` parents. Not needed for the create form, which has no clipping parent; revisit if a later caller is clipped.

**Hover and keyboard highlight look different.** Following the canvas: hover is a light stone background (`hover:bg-stone-50`), the keyboard highlight is a 2px emerald outline, the chosen option has the ivory background and a check mark. Moving the pointer over an option also moves the highlight, so the two never point at different options for long.

**`open` resets when `disabled` changes.** `open` is a writable `$derived` that recomputes to `false` whenever `disabled` changes and is set to `true` by opening, so a form that disables the select mid-choice closes it, and re-enabling never pops the old list back. `choose` also refuses while disabled. Alternative: an `$effect` that calls `close()`. Rejected: writing state from an effect is what Svelte 5 steers away from, and the derived needs no cleanup.

**The label is a `<label for>` the button.** Clicking it acts like clicking the button, as members expect from every other field. `aria-labelledby` stays, so the listbox shares the name.

**Hidden input only when `name` is set.** Keeps the component usable both in `bind:value` forms (PR 3's form posts JSON) and in plain progressive-enhancement forms.

**Type-ahead buffer of 500 ms**, matching on the option's `label` prefix, case-insensitive, starting after the current highlight for a single letter and at it for a longer search (so "e" then "ex" stays on Experienced Member), wrapping at the end. When the buffer is one repeated letter it cycles through matches, as native selects do. While the buffer is not empty, Space is added to it rather than choosing, because two of the Who can work on it names contain spaces ("Some experience", "A steward").

**Navigation helpers stay inside the component.** Next/previous enabled option and the type-ahead match are about 30 lines. Alternative: a separate pure module with a node table test. Rejected: one more file for one caller, and the Chromium spec already drives them through real key presses.

**`xpFromEco` moves to `$lib/policy.ts`.** Policy is already the isomorphic home of `POLICY.grants.ecoToXpRatio`; the function is three lines and pure. `$lib/server/rewards.ts` keeps `export { xpFromEco } from '$lib/policy'`, so `wayfinder-rewards.ts`, `wayfinder-backfill.ts` and `rewards.spec.ts` need no change. Alternative: compute `Math.round(eco * ratio)` inside `sizes.ts`. Rejected: two copies of the rounding rule is exactly the drift the plan forbids.

**Sizes as an ordered readonly array plus a lookup.** `TASK_SIZES` (ordered `SizeInfo[]`, frozen), `TaskSize` type, `isTaskSize()` guard, `getSize(id)`, `formatReward(eco, xp)`. XP is computed when the module loads, from `xpFromEco`. Tasks will copy the base ECO onto each row at creation (PR 3), so later edits to this table never rewrite old tasks.

## Risks / Trade-offs

- [A clipping parent (`overflow: hidden`) would cut the list off] → none in PR 3's form; documented here so a later caller knows to check.
- [Unused code merges before its first caller] → small, fully tested, and PR 3 is next in the build order; merging early keeps PR 3's diff about tasks.
- [Moving `xpFromEco` touches `rewards.ts`, which the ledger PR also edits] → a one-line change at the function's old spot; a conflict, if any, is trivial.

## Migration Plan

None. No data, no routes, no member-visible change.

## Open Questions

None.
