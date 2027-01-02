# Design system and template library

Reusable library in `frontend/src/components/ui/`, including templates
with no current use yet: build from here instead of recreating markup.
Portuguese version: `docs/design-system.pt.md` (full reference).

## Tokens (`frontend/src/style.css`)

Semantic `--rgb-*` colour triplets mapped to Tailwind v4 `@theme` `--color-*` (light/dark, accent palettes, AA),
`--space-1..8`, `--font-size-xs..2xl`, `--radius-sm|md|lg|full`,
`--shadow-sm|md|lg`; classes for buttons, inputs, cards, badges,
alerts, empty/loading states, modals, batch lists and data tables.
44px targets, visible focus, reduced motion, density/text-size prefs.

## Components (`components/ui/index.js`)

`UiButton` (primary/secondary/danger/danger-outline/ghost/dark/icon,
`loading`), `UiInput`/`UiSelect` (accessible label/hint/error,
type-preserving select values), `UiCheckbox` (44px target,
indeterminate), `UiModal` (focus trap, Escape, scroll-lock, `size` sm/md/lg/2xl/xl,
`busy` blocks close), `UiConfirmModal` + `confirmDialog`/`confirmDanger` (`services/confirmDialog.js`, promise-based replacement for `window.confirm`: single host in `App.vue`, queued requests, `role=alertdialog`, Escape/backdrop cancels, destructive variant focuses Cancel), `UiCard`, `UiBadge`, `UiMetricCard` (KPI with
scope subtitle, optional `padded`/`title-class`/`value-class` for
migrating existing cards without changing the look), `UiSegmentedControl` (radiogroup, arrow/Home/End
keys), `UiAlert`, `UiEmptyState`, `UiLoadingState`, `UiErrorState`,
`UiDataTable` (`head-<key>` replaces the `<th>`, e.g. `SortableTh`;
`#empty`, `row-class`, `row-click`, `plain`/`framed`),
`UiBatchToolbar`, `UiBatchList`.

## Batch template (tables/lists, site-wide)

`useBatchSelection(() => items, keyFn)` for selection (all/none/
predicate/threshold/toggle), `UiBatchToolbar` for the uniform bar
with adaptable thresholds, `UiBatchList` or an own table with a
checkbox per row. Button counts must match what is really processed;
confirm before delete/apply; partial failures stay selected and are
reported; success clears selection; undo where available.

Applied examples: possible duplicates (confidence thresholds, delete
or keep both in batch) and Categorize Backlog by Entity (select
groups, batch or newly created category, create entity/rule in batch).

## Migration status (PR6A, 23 Dec)

Transactions, Analysis and Home (views + subcomponents) use only Ui*:
zero raw `<table>`/`<button>`/`<input>`/`<select>` in that scope
(before: 7/66/28/24), subcomponents under 300 lines, guarded by the
`pr6aDesignSystemViews` test. The empty Home shows a light 3-step
onboarding (import statement → link transfers → organise the 10
largest groups), dismissible and never blocking navigation. Base
look, themes and the accessibility panel are unchanged.

## Migration status (PR6B, 23 Dec)

Planning and People/Debts (views + subcomponents) also use only Ui*:
zero raw `<table>`/`<button>`/`<input>`/`<select>` in that scope
(before: 3/78/29/17, 185 Ui* uses after), subcomponents under 300
lines (recurring/bills panels and person summary/transactions/debts
extracted), guarded by the `pr6bDesignSystemViews` test. People
modals run on `UiModal`, the three tables on `UiDataTable` with
sortable headers and captions, forecast/profile metrics on
`UiMetricCard` with scope subtitles, and batch selection
(`useBatchSelection`) powers settlement suggestions and linking
transactions. Base look, themes and PT-PT/EN unchanged.

## Frontend tests (Vitest)

`npm run test:frontend` (root) or `npm test --prefix frontend` runs
Vitest + Vue Test Utils + jsdom (dev-only, exact-pinned, no native
addons) over `frontend/tests/`: Ui* components (variants, accessible
labels/errors, segmented keyboard, modal busy/Escape, data table),
batch selection (`useBatchSelection`, `UiBatchToolbar`/`UiBatchList`,
settlement suggestions) and PT-PT/EN formatting plus metric
labels/scopes. The prepared CI in `packaging/ci/ci.yml` runs them
(`npm ci && npm test && npm run build` in `frontend/`); the active
`.github/workflows/ci.yml` only gains this when the owner moves the
prepared file over it (the integration has no workflows permission).

## Future templates

Modal form (`UiModal` + fields + footer), list page (header +
search/sort + batch list/table + states), destructive detail
(card + warning alert + confirmation), dashboard (labelled stat
cards + status badges, no information dump).
