# Design system and template library

Reusable library in `frontend/src/components/ui/`, including templates
with no current use yet: build from here instead of recreating markup.
Portuguese version: `docs/design-system.pt.md` (full reference).

## Tokens (`frontend/src/style.css`)

Semantic `--color-*` colours (light/dark, accent palettes, AA),
`--space-1..8`, `--font-size-xs..2xl`, `--radius-sm|md|lg|full`,
`--shadow-sm|md|lg`; classes for buttons, inputs, cards, badges,
alerts, empty/loading states, modals, batch lists and data tables.
44px targets, visible focus, reduced motion, density/text-size prefs.

## Components (`components/ui/index.js`)

`UiButton`, `UiInput`, `UiSelect`, `UiModal`, `UiCard`, `UiBadge`,
`UiAlert`, `UiEmptyState`, `UiLoadingState`, `UiErrorState`,
`UiDataTable`, `UiBatchToolbar`, `UiBatchList`.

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

## Future templates

Modal form (`UiModal` + fields + footer), list page (header +
search/sort + batch list/table + states), destructive detail
(card + warning alert + confirmation), dashboard (labelled stat
cards + status badges, no information dump).
