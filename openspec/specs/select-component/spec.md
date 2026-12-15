# select-component Specification

## Purpose

The designed single-choice select (`$lib/components/Select.svelte`) used where each choice needs a one-line description and a value beside it, such as a task's Size and Who can work on it. Search-as-you-type pickers (the rewards member picker) are a different pattern and not covered here.

## Requirements

### Requirement: Closed select shows the choice

`$lib/components/Select.svelte` SHALL render a visible label and a button. With nothing chosen the button shows the placeholder text. With an option chosen it shows the option's name in bold, then " · " and its description, and its value (the `detail`, such as "250 ECO · 375 XP") on the right. A `compact` select shows only the chosen option's name. The button always shows a chevron. A value that matches no option counts as nothing chosen.

#### Scenario: Nothing picked

- **WHEN** a Size select has no value and the placeholder "Pick a size"
- **THEN** the button reads "Pick a size"

#### Scenario: Medium picked

- **WHEN** the value is `medium`
- **THEN** the button shows "Medium", "· One to four hours" and "250 ECO · 375 XP"

#### Scenario: Compact

- **WHEN** a compact select has the value "Everyone"
- **THEN** the button shows "Everyone" and neither the description nor the detail

#### Scenario: Unknown value

- **WHEN** the value is `huge`, which no option has
- **THEN** the button shows the placeholder and no option is marked chosen

### Requirement: Open list of options

Activating the button, or clicking the label, SHALL open a list below it, with the chosen option highlighted (the first enabled option when none is chosen). A select with no options SHALL NOT open. Each option shows its name, its one-line description under the name, its detail on the right and a check mark when it is the chosen one. Moving the pointer over an enabled option highlights it. Clicking an enabled option chooses it, closes the list and returns focus to the button. Clicking outside the select closes the list without changing the choice.

#### Scenario: Pick with the pointer

- **WHEN** the member opens the list and clicks "Hard"
- **THEN** the value becomes `hard`, the list closes and the button shows Hard

#### Scenario: Click outside

- **WHEN** the list is open and the member clicks elsewhere on the page
- **THEN** the list closes and the value is unchanged

### Requirement: Keyboard use

The select SHALL work with the keyboard alone, with focus staying on the button and the highlighted option tracked separately from the chosen one:

- Closed: Down, Up, Enter, Space and Alt+Down open the list with the chosen option highlighted (the first enabled option when none is chosen); Home and End open it on the first and last enabled option.
- Open: Down and Up move the highlight to the next and previous enabled option and stop at the ends; Home and End jump to the first and last enabled option; Enter and Space choose the highlighted option and close; Alt+Up chooses and closes; Escape and Tab close without changing the value.
- Type-ahead, open or closed: typing printable characters highlights the next enabled option whose name starts with the typed text (case-insensitive), opening the list if needed; letters typed within half a second build one search; typing the same letter again cycles through the names that start with it. While a search is being typed, Space is part of the search (so "A s" can reach "A steward") instead of choosing.

#### Scenario: Arrow keys and Enter

- **WHEN** the button has focus, nothing is chosen, and the member presses Down, Down, Enter
- **THEN** the second enabled option is chosen and the list is closed

#### Scenario: Escape keeps the old value

- **WHEN** Medium is chosen, the member opens the list, presses Down to highlight Hard, then Escape
- **THEN** the list closes and Medium is still chosen

#### Scenario: Type-ahead

- **WHEN** the button has focus and the member types "h"
- **THEN** the list opens with Hard highlighted

#### Scenario: Space inside a search

- **WHEN** the list is open on "Everyone" and the member quickly types "a", Space, "s"
- **THEN** "A steward" is highlighted and nothing has been chosen yet

#### Scenario: Same letter cycles

- **WHEN** two options start with "E" and the member types "e" twice
- **THEN** the highlight moves from the first to the second

### Requirement: ARIA

The button SHALL have role `combobox`, `aria-haspopup="listbox"`, `aria-expanded`, `aria-controls` naming the list, `aria-labelledby` naming the label, and `aria-activedescendant` naming the highlighted option while open. The list SHALL have role `listbox` labelled by the same label. Each option SHALL have role `option`, a unique id, `aria-selected="true"` only on the chosen one, and `aria-disabled="true"` when disabled. The error text SHALL show under the button, which then gets a red border. The hint and the error SHALL be referenced by the button's `aria-describedby`, and an error SHALL set `aria-invalid="true"`.

#### Scenario: Screen reader names

- **WHEN** a Size select is rendered
- **THEN** the combobox's accessible name is "Size"

#### Scenario: Options change while open

- **WHEN** the list is open on its fourth option and the options shrink to two
- **THEN** `aria-activedescendant` is removed rather than naming a missing option

#### Scenario: Error is announced with the field

- **WHEN** the select has the error "Pick a size. It sets what the task pays."
- **THEN** the combobox is `aria-invalid="true"` and its description includes the error text

### Requirement: Disabled options

An option marked disabled SHALL be shown grayed out, SHALL be skipped by the arrow keys, Home/End and type-ahead, and SHALL NOT be chosen by a click.

#### Scenario: Click on a disabled option

- **WHEN** "An admin" is disabled and the member clicks it
- **THEN** the value does not change and the list stays open

#### Scenario: Arrows skip it

- **WHEN** the second option is disabled and the member presses Down from the first
- **THEN** the third option is highlighted

### Requirement: Disabled select

When the whole select is disabled, the button SHALL be disabled and SHALL NOT open. Disabling it while the list is open SHALL close the list, and enabling it again SHALL NOT reopen it.

#### Scenario: Disabled while sending

- **WHEN** the select is disabled and the member clicks the button
- **THEN** no list appears

#### Scenario: Disabled while open

- **WHEN** the list is open and the form disables the select
- **THEN** the list closes and a click on an option changes nothing

### Requirement: Works in a form and in code

The value SHALL be bindable (`bind:value`) and the component SHALL call an optional `onchange` with the new value when the member changes it. When given a `name`, it SHALL include a hidden input with that name and the chosen value, so a plain form post carries it.

#### Scenario: Form post

- **WHEN** a select with `name="size"` has Easy chosen inside a form
- **THEN** the form data contains `size=easy`

#### Scenario: onchange fires once per change

- **WHEN** the member picks Hard while Medium is chosen
- **THEN** `onchange` is called once with `hard`; picking the already chosen option calls it not at all
