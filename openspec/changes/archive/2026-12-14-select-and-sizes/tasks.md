## 1. OpenSpec setup

- [x] 1.1 Run `openspec init --tools claude` and add the project context and rules to `openspec/config.yaml`

## 2. Sizes (tests: `src/lib/tasks/sizes.spec.ts`, `src/lib/server/rewards.spec.ts` still passing)

- [x] 2.1 Move `xpFromEco` into `$lib/policy.ts`; re-export it from `$lib/server/rewards.ts`; point the comment in `$lib/wayfinder/videos.ts` at its new home
- [x] 2.2 Write `$lib/tasks/sizes.ts`: `TaskSize`, ordered `TASK_SIZES`, `getSize`, `isTaskSize`, `formatReward`, XP from `xpFromEco`
- [x] 2.3 Spec: order, ECO amounts, descriptions, XP at 1.5 (45/150/375/713), XP equals `xpFromEco(eco)` for every size, guard accepts the four ids and rejects others, reward wording, module imports nothing from `$lib/server`

## 3. Select component (tests: `src/lib/components/Select.svelte.spec.ts` in Chromium)

- [x] 3.1 Write `$lib/components/Select.svelte` with the option type, props (`options`, `value` bindable, `label`, `placeholder`, `hint`, `error`, `name`, `compact`, `disabled`, `onchange`), closed and open rendering per the canvas
- [x] 3.2 Keyboard: open keys, arrows, Home/End, Enter/Space/Alt+Up choose, Escape/Tab close, type-ahead with cycling and Space inside a search, disabled options skipped; no options → never opens; unknown value → placeholder
- [x] 3.3 ARIA wiring: combobox, listbox, options, activedescendant, describedby for hint and error, invalid
- [x] 3.4 Outside click closes; pointer hover moves the highlight; highlighted option scrolled into view
- [x] 3.5 Run the Svelte autofixer until clean
- [x] 3.6 Component spec: closed rendering (placeholder, chosen, compact), pick with pointer, arrows + Enter, Escape keeps value, type-ahead, cycling and Space inside a search, unknown value shows the placeholder, disabled option click and skip, disabled select, outside click, ARIA names and error description, hidden input in form data, onchange once per change

## 4. Verify

- [x] 4.1 `pnpm check` and `pnpm test:unit -- --run` pass
- [x] 4.2 Look at the select in a browser at desktop and phone width (a scratch page or the component test), then remove any scratch page
