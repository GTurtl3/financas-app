# Changelog

All notable changes to FinançasApp. Versions follow the GitHub releases.

## Unreleased

- Accessibility contrast: computed WCAG AA audit of the design tokens (light/dark x 5 accent colours; a real-browser axe run is still pending — no usable headless browser in the build environment). Fixed the failing pairs: light `faint` text on raised surfaces (3.86:1 -> 4.66:1), dark `muted`/`faint` on `surface-3` (4.04:1 -> 4.80:1), the focus ring on the dark sidebar now uses `sidebar-ink` (purple/pink accents were 2.51:1/2.96:1, now >=16:1), and the bulk-bar selected icon uses `text-primary` instead of the dark-surface-only `primary-bright` (~1.9:1 on a light card). New `token-contrast` test asserts every core pair (text, badges, solid buttons, selected/disabled, sidebar, placeholder, focus, input borders, progress, chart series) so tokens cannot regress silently. No features, dependencies or data changed.

- Confirmations use the design system instead of the browser dialog: all 55 `window.confirm` call sites now go through `UiConfirmModal`/`confirmDialog` (promise-based, queued, `role=alertdialog`, focus trap, Escape/backdrop cancels, focus returns to the opener; destructive actions get a danger button and initial focus on Cancel so an accidental Enter never executes them). Same messages, same cancel-is-a-no-op semantics, PIN/step-up gates unchanged. No features, dependencies or data changed.

- Release evidence: the prepared CI template (`packaging/ci/ci.yml`) Docker smoke now also requests `/` and checks the compiled SPA shell, not only `/api/health` (dependency-audit gates for backend and frontend were already in the template and are now asserted by tests). No app behaviour, dependency or data change.

- Screenshot UI defects: the desktop sidebar now scrolls its navigation internally so the footer (PT/EN, Privacy, Lock, Help) can never be cut off at short heights, names truncate with a full-name tooltip, and main content reserves a right gutter on desktop so the floating accessibility button never covers content. Organize keeps a single primary action ("Organize automatically"; safe-batch review and accepting group suggestions are secondary), the guided estimate collapses thresholds that need the same decisions (e.g. 90% and 100%) and labels gross impact (absolute income+expenses, all years, remaining queue only) with covered/remaining transactions, empty recommended categories collapse to one discoverable line, and Transactions "select all filtered" is a discreet ghost action whose bulk actions (or any selection over 200) ask for explicit confirmation naming the action, count and scope before applying. No features or data removed.

- Privacy is now real masking, not blur: with Privacy on, amounts render as fixed-width •••• from the shared formatters and descriptions, person/account/category names, chart values/tooltips/Y-axis ticks and one-time secrets (pairing code, recovery key, API token) are masked too — the real value is not in the DOM, tooltips or the accessibility tree. Editable form fields keep their value while you edit them. System PIN controls stay disabled while the PIN state is unknown, and the pairing-code field is a password field. Privacy still does not lock the session (that is the PIN).

- TypeScript phase 2 (ADR 009): `useAnimatedNumber`, `useRecentChoices` and `usePrivacyMode` composables converted with strict types. No behaviour, runtime dependency or backend change.

- Simpler Organize → Review: technical metrics and the local backtest are hidden behind a closed "Technical detail" section and only load when opened; advanced triage queues and modals only mount when opened. No features or data removed.

- Security: `POST /automation/apply` with `apply_all` now has a server-enforced 80% confidence floor; going below it requires explicit manual confirmation with the expected total (reviewed selection, step-up, undo). Hand-picked items are unchanged.

- TypeScript phase 1 (ADR 009): exact dev-only `typescript` 6.0.3 + `vue-tsc` 3.4.5 (TypeScript 7.1.2 cannot run vue-tsc yet), minimal strict `tsconfig` with `allowJs`, `npm run typecheck`, and the pure `queryState`/`asyncTab` utils converted. No runtime dependency, backend or behaviour change.

- Security: automation policy is server-enforced — a client flag can no longer lift the €500 merchant cap, and locked transactions are untouched (category, person and tags) by suggestion batches.

- Simpler core: 4-item navigation (Home, Transactions, Organize, Advanced; Analysis moved into Advanced, one visible list, no duplicate Import), Home opens on the last month with data with account balances expanded and recent transactions, and the collapsed sidebar never clips Privacy/Help/PT-EN labels. No routes, data or features removed.

- Security: mobile tooling dependencies `tar` (low, GHSA-h4px-73qx-fmc4) and `minimatch` (moderate, GHSA-p9q2-3w37-w9wr) updated to fixed patch versions via overrides. No app code changed.

- Smaller Analysis and Organize/System downloads: Chart.js registers only what the charts use, and each Organize/System section is loaded when opened (with a loading state and a reload option if it fails). No features or data changed.

- Release security fixes: `read` API tokens no longer leak person/account names or individual price rises, `write` scope is documented as full-read, runtime secrets outside `data/` are blocked by `.gitignore`/packaging gate, and the idempotency contract now matches the sensitive operations that honour it.

- Release fixes: Organize tabs are keyboard-navigable with tab panels, Privacy is visible in the light-theme sidebar, Transactions renders one layout instead of duplicated mobile/desktop DOM, PT no longer ships the identity dictionary chunk, and charts respect reduced motion/accent changes.

- Simpler structure phase 2: Home shows one next step plus balance/month, Analysis shows summary KPIs before collapsed detail, and secondary forms/optional transaction fields use progressive disclosure. No features or data removed.

- Simpler structure: More groups start closed, Transactions/Profiles keep one visible primary action with secondary actions in a reusable menu, and Organize tabs use plain Import/Review/Advanced labels. No routes, data or features removed (ADR 008).

- Guided path to 100%: ordered exception groups now show decisions remaining, top-5/10 impact, decisions estimated for 80/90/100%, per-group cumulative progress, keyboard navigation/apply/skip/undo, safe-batch entry, similar-group preview with atomic confirmation and undo, and a second wave of recommended categories after decisions. Nothing is invented or applied without verification.

- Organize empty state: Recommended categories now clearly says when none await verification (confirmed/rejected ones do not return; thresholds unchanged), and Advanced sections remain closed by default.

- Recommended categories: Organize can now invent missing category names (PT/EN) from uncategorized groups/entities/recurring items with reason, transaction/€ impact and similar existing categories. Preview only — nothing is created or applied until the user verifies, renames or picks a similar category; confirmation can apply the preview batch and undo removes it.

- Entity/person/recurring recognition: legal forms stripped from merchant keys, channel sub-merchant grouping, entity aliases wired into suggestions, truncated-token merchant variants, and recurring candidates with cadence regularity, amount range, next date, majority category and income direction.

- People matching uses whole words ("ANA" no longer matches "BANANA") and abstains when two people tie. Recurring detection now also finds variable-amount direct debits (utilities): 4+ monthly/quarterly charges, identified merchant, under EUR 500, shown with their range; still created only on confirmation, with undo.

- Coverage toward 100%: consistent person history and merchant variants now suggest in review (never auto-apply), deterministic refund/pension/fees income patterns, transfer text no longer overwrites salary/known-entity/history, brand history works with person/MB Way tags, local ML also learns low-weight from auto/import classifications and picks the best sign-compatible category, opaque groups key on the Multibanco entity, exception groups suggest only on majority agreement with sample descriptions, and suspicious Transferências-entre-Pessoas rules (salary/insurance/company) get a preview with confirmed reversible pause.

- Organize simplified: detailed triage/enrichment/suggestions moved under a closed Advanced section (no duplicate queues under the single action); counter scopes labelled and reconciled (badge = quarantine + uncategorized expenses/income all years; advanced triage can exceed it with categorized transfers/duplicates; Analysis category counts are expenses in the selected period/mode; gross impact and transfer-pair impact defined).

- Desktop Privacy/Lock/Help moved into the sidebar footer: no floating/sticky global bar can cover page actions (e.g. Associate Transactions) while scrolling. Profile cleanup also catches long numeric/alphanumeric code profiles.

- Profile cleanup now also catches existing bank-abbreviation entities (Dep/Lev/Cpr and short code + numeric reference, including 0-transaction profiles) in the safe preview; only zero-linked candidates are pre-selected, debts/settlements stay blocked, and removal remains reversible.

- Profiles/header overlap fix: desktop sticky actions now sit on an opaque bar and the compact title appears only after the page header, so nothing floats over titles/tabs; an invalid/deleted selected profile clears stale detail and error state, profile rows always show linked-transaction count (keywords only when different from the name) and zero balances render as an em dash.

- Browser-audit UI fixes: privacy blur now covers transaction/profile/account amounts and metric subtitles (labelled visual-only), mobile header keeps title/lock/add on screen at 320px, Transactions filters/table fit 1432px, Profiles header wraps with visible selection, Organize loads 30 exception groups first with honest ordering (most transactions, € tie-break), no category pre-selected without confidence, partial panel failures no longer hide exceptions, error states always offer retry, Organize/Planning tabs use tab semantics and Back restores subtabs, new-transaction form never defaults to inactive/cash account, System PIN state shows loading instead of a false “no PIN”, account enums are human labels, normalized duplicate categories are rejected and rule learning never overwrites a different existing category.

- Full-audit P1 fixes: restore only accepts the exact canonical trigger bodies (extra columns/subqueries/instructions rejected), payment channels without a sub-merchant no longer auto-categorize from history in either engine, auto-paused rules truly stop matching and generic/short rule keywords are rejected, and company-lookup preview (the external-send step) now requires the same PIN step-up as confirm.

- Accessibility gate: axe-core 4.14.1 (dev-only, exact pin) now checks the five main pages (Home, Transactions, Organize, Analysis, More) in CI for critical/serious WCAG 2.x A/AA violations with synthetic data; jsdom cannot measure color-contrast, so that rule stays covered by the existing contrast tests and real-browser checks. More section ids no longer contain spaces, so their aria-labelledby references resolve.

- Unencrypted CSV exports (Reports and Insights annual) now require a reauthenticated session/PIN (PIN_NOT_SET when no PIN is set, like backup/recovery kit/vault plain export), with the requirement stated before the click. New global Privacy toggle (mobile + desktop) blurs amounts and charts, persists only the on/off preference on this device and reverses in one click.

- Transaction form: Direction only appears for Transfer/Debt settlement (Expense/Income/Refund already fix the sign), profile picker is searchable and renders at most 51 options while keeping the selected profile, and the date field follows the app language. Transactions now explains, with a cent-exact formula, why the all-history balance excluding transfers differs from the current account balance (opening balance, excluded transfers and statement adjustment; API summary gains `balance_context`).

- Navigation state now lives in the URL (Analysis period/mode/account/drilldown, Transactions filters/sort/page, Planning and Organize structure tabs), so Back/refresh restore the same view; Profiles, Planning and System gain More breadcrumbs; Organize opens on categorization when that queue exists and its summary chips are actions; an empty Dashboard month offers a real Import CTA.

- Security checklist pass: PIN/pairing limited to 5 failed attempts per 15 min (429 + Retry-After, successes do not count), explicit CSP (scripts same-origin only) + no-referrer, log redaction for IBANs/tokens/long references, session revalidated on bfcache restore (Back button).
- New/Edit transaction form: required fields marked (*, aria-required), per-field errors with aria-invalid/describedby and focus to first invalid, unsaved-draft confirmation on Escape/Cancel/close; accessibility panel capped to the visible viewport (safe-area); initial loading no longer flashes zero counts/empty states.

- Responsive guardrails: no horizontal page overflow, buttons wrap instead of being cut, table actions column stays visible (sticky), long names truncate with tooltip; Analysis “No category” now opens uncategorized transactions; clearing filters also resets sorting; junk-profile cleanup only pre-selects profiles with zero linked transactions.
- Payment channels without a sub-merchant (e.g. PayPal Europe) can no longer be categorized as one whole group or turned into a rule/profile; only repeated exact-amount clusters (3+, subscription-like) are decidable one by one. People & Entities gains reversible junk-profile cleanup with preview/undo (transactions/categories untouched, debts block removal).

- Profile discovery no longer suggests payment channels/generic bank labels (COB REC, foreign/card/MBW/TPA purchases, direct-debit codes, numeric references): it reuses the engine extraction, keeps the real sub-merchant, and merges truncated name variants into one candidate.

- Compact sticky page title on desktop: once the page heading scrolls away, the title stays visible as a small chip on the same floating row as Lock/Help (no background band, no extra height); mobile already keeps the title in its top bar.

- Organize simplified to one primary action: "Organize automatically" chains rules/entities, the calibrated engine and the >=70% batch preview (large-batch confirmation still first, empty preview never opens); the four pipeline cards and duplicate engine/batch buttons are gone, internal tools live under Advanced.

- Premium motion foundation: centralized motion tokens (durations/easings/shifts), transform/opacity-only animations, button press microinteraction, `UiProgressBar` (scaleX) and `useAnimatedNumber` for headline KPIs, all honoring prefers-reduced-motion; Organize now shows an animated categorized-movements progress bar. No new dependencies.

- Lock/Help on desktop now float as solid buttons only, with no background band covering the content scrolling underneath.

- Categorization: history now generalizes across branches of the same brand, for review only (confidence 75, never auto-applied): requires 2+ known branches, 3+ examples and a single category; abstains on generic words, common surnames, payment aggregators, transfers, cash and amounts from EUR 500.

- Compact accessibility button: icon only at rest, name expands on hover or keyboard focus; page bottom padding now also clears the button and bottom bar between 640 and 1023px and on devices with a safe area.

- Real-impact categorization: capital/bank-cheque movements separated from operational expense % (gross % kept in API), categorized-movements progress with movements remaining to 80%, guided giant/capital groups with suggested category (user confirms), assisted batch includes consistent history 60-69 in preview only and sorts groups by movement count, anonymized learning export with preview (hashed groups/tokens, aggregates only, step-up).

- Performance at 60k movements (same results, hash-identical overview/suggestions/dashboard on the synthetic benchmark): organization suggestions ~4.0-8.7s -> ~0.9-1.5s (PT lexicon indexed by first token instead of ~250 substring checks per movement, exact early exit in the rule matcher, description normalized once per movement, merchant key reused by duplicate/recurring detection) and stats overview ~0.7-2.7s -> ~0.55-0.83s (mode-specialized SQL effect expressions computed once per row in inner subqueries, no temp excluded-ids table when empty, available years via recursive skip-scan on the date index, currency fast path). No new dependencies, no schema change.

- Security/UI second pass (frontend): web ignores stored apiBase (same origin only; native shell keeps it), CSV downloads go through authenticated fetch/blob, WCAG contrast and aria-label fixes, secrets cleared from token panel, initial loading state, i18n single-pass, dead SummaryStatCard/EmptyState components removed.

- Unify accounts like profiles: similar accounts now have principal choice, multi-source preview (balances/movements/rules), transactional merge and single undo, visible in Organization Suggestions.

- Cold-start benchmark (synthetic PT, no rules/history, capital/transfers excluded): 79.4% of movements and 88.3% of EUR auto-categorized at >=92, +11.1% assisted at 75, 0 wrong. Uber/Bolt/Worten/IKEA/rent promoted to unambiguous lexicon (Uber Eats still restaurants via longest match).

- Security audit: company-lookup confirm now truly requires reauthenticated session (step-up list), external fetch refuses redirects (SSRF) and streams with a 200k cap, lookup cache expires after 30 days, preview rate-limited 20/min.

- Opt-in online company discovery (People & Entities): per-query consent, sends only normalized company name to Wikidata (CC0) or VAT/NIPC to EU VIES (free, no key), never people/amounts/dates/accounts, preview with suggested category, confirm creates a local rule, local cache. Lexicon: AT/Autoridade Tributária -> Taxes deterministically (92).

- Automation coverage: local ML now also trains on movements categorized by explicit rules/group decisions/accepted suggestions (weight 0.5; locked/manual weight 1, cap 84 unchanged) so batch-categorized history no longer leaves ML blind; internal-transfer hints include PayPal/Curve/Wise/Bunq/N26/Monese/Skrill/Neteller and the modal explains pairs need 2 imported accounts.

- Fix (UI priorities): Lock/Help always visible in a sticky top bar, accessibility button icon-only below 2xl so it stops covering content, Cleanup & Automation sticky bar no longer flickers (reserved height + hysteresis sentinel), dashboard month picker localized PT/EN with empty-month explanation and side-by-side cards on xl, "to confirm" metric labelled as uncategorized income+expenses absolute value all years, quarantine one-click ignore-recommended with undo and zero-count bulk buttons hidden.

- Design review (front-end): secondary views (Goals/Investments/Loans/Net Worth/Reports) now use the shared UiButton variants instead of hand-rolled button classes; redundant variant-duplicating classes removed in People.

- Design review (front-end): breadcrumbs (More › page) on secondary areas via the shared PageHeader, chart series colours now read design tokens (theme-aware, no hardcoded hex), main scroll-padding so keyboard focus is never hidden under the sticky compact bar (WCAG 2.2 SC 2.4.11), and modals become bottom sheets with more height on small screens.

- Profiles: unify similar duplicates in one go — pick the main profile, preview movements/debts/aliases/rules, transactional multi-source merge (aliases included) with single Undo.

- UI: Organize action cards are now fully clickable with no repeated inner button (one primary action per context); duplicate-button audit across all tabs in `docs/ui-botoes-auditoria.md`.

- Categories/guardrails: missing real categories added idempotently (Education and Training, Food and Groceries, Work and Business, Travel, Pets; Health already existed; seed 23) with PT lexicon mapping (ISLA/university -> education, supermarket/bakery -> food, vet -> pets, airlines/hotels -> travel); batch review lexicon (92) overrides ML so ISLA/supermarket never land in generic Shopping, and company suffixes (LDA/SA/...) or single-name self transfers never enter as Transfers Between People.

- Fix: batch review >=70% preview no longer promises what apply refuses — ML/group candidates are filtered by category type vs movement sign (a positive refund never gets an expense category), channel groups without sub-merchant (PAYPAL EUROPE) never enter as Transfers Between People, mixed-sign groups are split by sign in the preview, and confirm is atomic with a summarized "nothing was changed" error instead of partial failure.

- Fix: expanded Cleanup & Automation cards were also sticky and overlapped content while scrolling; only the compact bar is sticky now and "Expand cards" scrolls back to the top. New safe batch review of ML/group suggestions >=70% (`POST /api/v1/automation/batch-review`): grouped preview with per-group deselection, nothing applied without explicit confirmation, server recomputes candidates (client can only exclude groups), large (>=500 EUR), locked, ambiguous and unsafe transfer-text movements stay out, and the applied batch has Undo. Backlog batch apply is now ONE transactional request (`POST /api/v1/automation/groups-bulk`, all-or-nothing, summarized error) instead of one request per group hitting the app rate limit (HTTP 429) with partial failures.

- Backlog coverage: OUTROS decomposed (channel sub-merchant extraction PAYPAL *NETFLIX -> NETFLIX, known short tokens BP/CP/BK, digit-glued tokens, opaque groups split by kind with decidable/channel flags), PT lexicon expanded with obvious merchants and longest-match wins (NOS CINEMAS is leisure, not telecom), clear suggestion bands (>=80% accept in batch, 70-79% select-to-review). Four real BOTH categories added idempotently to existing databases without renaming (Transfers Between People, Refunds and Shared Expenses, Savings and Investment, Credit and Debt; seed now 18) and person transfers/MB Way now suggest Transfers Between People, never Taxes. Modal header/close always visible (only the body scrolls, design-system wide) and the sidebar stays fixed while content scrolls.

- Fix: exceptions panel refreshes before the success banner (counts were pre-run, e.g. 813 vs 812 groups), undo clears the stale result panel, and the engine returns post-run `remaining_uncategorized`; no-suggestion movements are counted separately from below-threshold. Coverage: strong history (>=5, >=90% share) reaches 96 so 100-500 EUR merchant purchases auto-apply, explicit salary and account-maintenance fees classify deterministically, and transfer/MB Way text never auto-classifies as expense without an explicit user rule.
- Fix: calibrated engine no longer applies zero on consistent history (Laplace 3/3=80 was always below the 90 threshold; consistent history now reaches up to 94), ATM withdrawals align with their 92 threshold, stamp-duty variants classify as bank fees, and every run shows a persistent result panel with applied/eligible/exception breakdown instead of only a toast.
- Fix: chart axes/dates/legend were unreadable in dark mode — tokenColor read `--color-*` (already `rgb(...)`) and wrapped it again, producing invalid colours; it now reads the `--rgb-*` triplets and Chart.js defaults use ink-2 (WCAG AA) for ticks/legend/tooltip.
- Fix: the four Cleanup & Automation action cards (explicit rules, backlog by groups, internal transfers, profile detection) now sit at the top of the tab, before the exceptions/triage/suggestions lists, keeping the sticky compact bar on scroll.
- Refactor (ADR 006, red-zone draft): PIN/instance-secret/bootstrap crypto helpers extracted verbatim from `localAuth.js` (602→552 lines) into `auth/cryptoHelpers.js`; zero behaviour change, public API re-exported unchanged. The session closure itself was not touched.
- Refactor (ADR 006, red-zone draft): vault paths + atomic IO helpers extracted verbatim from `vaultService.js` (585→527 lines) into `services/vault/io.js`; zero behaviour change, public API unchanged. Unlocked-state/DEK handling was not touched.
- Refactor (ADR 006): legacy column/seed `ensure*` helpers extracted from `database.js` (491→344 lines) into `db/ensureColumns.js`; zero behaviour change (same SQL, conditions and call order). `database.js` is now under 450 lines.
- Refactor (ADR 006): movement payload validation (create/update, relations, manual linking) extracted from `transactionService.js` (464→337 lines) into `services/transaction/validation.js`; zero behaviour change. `transactionService.js` is now under 450 lines.
- Fix: pointer cursor restored on clickable elements (buttons, links, selects, summaries, labels) — Tailwind v4 preflight had removed it from buttons; disabled controls keep `not-allowed`.
- Refactor (ADR 006): transaction listing (filters/sorting) and read-by-id extracted from `transactionRepository.js` (536→388 lines) into `repositories/transaction/queries.js`; zero behaviour change. `transactionRepository.js` is now under 450 lines.
- Refactor (ADR 006): profile deletion with audit snapshot/undo extracted from `personService.js` (521→434 lines) into `services/person/deletion.js`; zero behaviour change. `personService.js` is now under 450 lines.
- Refactor (ADR 006): read-only cleanup report (duplicate/overlap detection) extracted from `cleanupService.js` (557→370 lines) into `services/cleanup/report.js`; zero behaviour change. `cleanupService.js` is now under 450 lines.
- Refactor (ADR 006): internal-transfer pairs (preview/auto-link/undo) extracted from `transactionService.js` (642→464 lines) into `services/transaction/transfers.js`; zero behaviour change.
- Refactor (ADR 006): duplicate/recurring review extracted from `organizationService.js` (582→394 lines) into `services/organization/review.js`; zero behaviour change. `organizationService.js` is now under 450 lines.

- Refactor (ADR 006): organization suggestion engine extracted from `organizationService.js` (837→582 lines) into `services/organization/suggestions.js`; zero behaviour change.

- Refactor (ADR 006): quick actions/auto-organize extracted from `TransactionsView.vue` (527→416 lines) into `composables/useTransactionQuickActions.js`; zero behaviour change. No Vue file over 450 lines remains.

- Refactor (ADR 006): transaction modals extracted from `TransactionsView.vue` (592→527 lines) into `composables/useTransactionModals.js`; zero behaviour change.

- Refactor (ADR 006): triage queue 1 classify/preview logic extracted from `TriageQueues.vue` (467→398 lines) into `composables/useTriageClassify.js`; zero behaviour change.

- Refactor (ADR 006): debt/settlement actions extracted from `PeopleDebtsView.vue` (472→413 lines) into `composables/usePeopleDebtActions.js`; zero behaviour change.

- Refactor (ADR 006): suggestion selection/apply logic extracted from `OrganizationSuggestions.vue` (515→413 lines) into `composables/useSuggestionSelection.js`; zero behaviour change.

- Refactor (ADR 006): sessions/pairing/PIN logic extracted from `SystemBackupPanel.vue` (524→420 lines) into `composables/useSystemAuth.js`; zero behaviour change.

- Refactor (ADR 006): planning CRUD forms (recurring/bills/budgets/reconcile) extracted from `PlanningView.vue` (551→267 lines) into `composables/usePlanningForms.js`; zero behaviour change.

- Refactor (ADR 006): statement upload/preview logic extracted from `StatementUploadCard.vue` (616→294 lines) into `composables/useStatementUpload.js`; zero behaviour change.

- Refactor (ADR 006): multi-file upload/batch extracted from `importService.js` (510→438 lines) into `services/import/batch.js` (dependency-injected, same public API); zero behaviour change.

- Refactor (ADR 006): transaction bulk actions extracted from `TransactionsView.vue` (665→592 lines) into `composables/useTransactionBulkActions.js`; zero behaviour change.

- Refactor (ADR 006): `process.env` centralised in `backend/src/config/env.js` (lazy reads, same defaults); zero behaviour change.

- Refactor (ADR 006): smart quarantine + rule suggestions extracted from `importService.js` (698→510 lines) into `services/import/quarantine.js` (dependency-injected, same public API); zero behaviour change.

- Refactor (ADR 006): import profiles + statement preview (parsing, read-only) extracted from `importService.js` (848→698 lines) into `services/import/preview.js` (dependency-injected, same public API); zero behaviour change.

- Refactor (ADR 006): triage queues + safe automation extracted from `organizationService.js` (981→837 lines) into `services/organization/triage.js` (dependency-injected, same public API); zero behaviour change.

- Gemini layout/backlog audit follow-up: payment channels (PayPal/Revolut/CPR/MB Way/Curve) are badged as channel/counterparty and excluded from select-all/accept-suggestions; backlog shows Selected/Ready/No-category counters, dynamic apply label, aria-invalid highlight + focus on first incomplete group, and a pre-apply summary (groups/movements/€/rules); cleanup cards collapse to a one-line sticky command bar while scrolling; language switcher stays visible (compact PT/EN) in the collapsed sidebar.

- Refactor (ADR 006, modularisation by domain): duplicate/recurring detection extracted from `organizationService.js` (1117→981 lines) into `services/organization/detection.js`; zero behaviour change.

- Organize: cleanup/automation action cards are sticky and compact while scrolling; backlog groups are pre-filled with calibrated-engine suggestions + confidence, with an accept ≥80% button, a valid/skipped summary, clear no-category validation (never silent), and OUTROS (no entity) excluded from group decisions.

- Layout: main content is fluid up to 1920px (was centred at 1152px with large empty side margins; Dashboard/More no longer narrower), and the language switcher wraps instead of clipping.

- Frontend majors (Dependabot #117, dedicated migration): Tailwind CSS 4 (CSS-first `@theme`, `@tailwindcss/postcss`, autoprefixer dropped, `tailwind.config.js` removed), Vite 8 + @vitejs/plugin-vue 6, vue-router 5, lucide-vue-next 1.0, vue 3.5.48. Visual scale preserved (`shadow-sm`→`shadow-xs`, default border colour restored); ADR 005.

- Docs: README download table now names the published v1.2.2 bundles/image; added `docs/release-notes-v1.2.2.md` (EN/PT-PT).

- Security: Dependabot triage — dev-only transitive `tar` (Capacitor CLI), `glob` and `minimatch` (test tooling) pinned via npm overrides to fixed versions; Dependabot now also covers `apps/mobile` and `apps/desktop`. No runtime dependency or major upgrade.
- Categorisation PR4: "Exceptions only" panel in Organize (100% Ui*, PT-PT/EN) — impact-ordered group queue with single decision (opaque groups never decided blindly), calibrated run with large-batch confirmation and Undo, real-vs-gross metric cards with categorized % and amount to confirm, and a local backtest card.

- Categorisation PR3: risk/value-calibrated engine (replaces the flat ≥95%/<€1,000 cap), pure-JS local Naive Bayes capped at 84 (suggests only), temporal backtest with cold-start dry-run, impact-ordered exception queue with cursor pagination, one-decision-per-group, >200/>€10,000 circuit breaker and auto-pause for corrected rules — `/api/v1/automation/*` API with step-up.

- Categorisation PR2: correspondence graph (economic classes, internal/top-up/refund/pass-through candidates), anonymous direct-debit series by cadence/amount and real-vs-gross metrics in the overview with a single effect source per movement (no double deduction).

- Categorisation PR1: generic-prefix suggestions are gone (`BITO DIRETO`/`COMPRA ESTRANG`/`TRF MBWAY`/`COB REC`, accent bug fixed via shared NFD normalisation), the PT lexicon now returns semantic keys resolved to the existing category (fail-closed, never creates or renames; caps 92/75, word-boundary matching), and the clean 14-category taxonomy plus cross-cutting tags applies to fresh installs only — existing databases stay untouched.
- Collapsible desktop sidebar (icons only, fluid transition, saved preference, tooltips/ARIA; mobile unchanged) and clickable app title/home icon back to Home, so wide tables get more room.

## 1.2.2 — 2026-12-26

- Fix Release workflow macOS jobs: GitHub retired the `macos-14` runner image, cancelling macOS jobs after 1s; draft now uses `macos-15`.

## 1.2.1 — 2026-12-26

- Fix Release workflow Windows Zip step: escaped quotes around the inline `node -p` version lookup reached Node with backslashes (`SyntaxError: Expected unicode escape`), failing `windows-portable` and cancelling the macOS jobs via fail-fast, so v1.2.0 never published. The prepared draft in `packaging/release/` now reads the version with native PowerShell `ConvertFrom-Json`, with a regression test; the owner still has to copy the draft over `.github/workflows/release.yml` before tagging v1.2.1. The failed v1.2.0 tag is not moved or recreated.

- Fix in People → Automatic Suggestions: transactions ineligible for settlement (linked transfer/refund pair, already allocated, or belonging to another person) are no longer suggested, and one ineligible transaction no longer makes the whole “Associate Selected” batch fail without associating any — eligible ones are recorded, skipped ones are reported in the feedback, and each transaction is now linked directly to the profile.

- Fix GHCR publish gate: the Ubuntu verify job packaged the Windows bundle, which the shared builder's anti-cross-packaging barrier rejects, so image publishing failed since the Linux/macOS portable bundles landed. The prepared workflow draft in `packaging/security/` now packages the native Linux bundle for the secret/data scan, with a regression test; the owner still has to copy the draft over `.github/workflows/publish-image.yml`.

## 1.2.0 — 2026-12-26

### Release v1.2.0 PR3/PR4: clean-user smoke, upgrade proof and version bump (26 Dec)

- Integrated clean-user smoke without Docker: clean start/bootstrap/401, account + 120-transaction import (COUNT 120, SUM -19140 cents), batch triage with exact undo, encrypted backup v2 + Recovery Kit wipe/restore with negative cases, full Vault cycle, and v1.1.4-schema upgrade with `.pre-v3.bak`, integrity/FK checks and proven rollback. Manual per-OS checklist PT-PT/EN. Version bumped to 1.2.0 in every manifest/lockfile; no external dependency, APK or sync changes.

### Release v1.2.0 PR2: Linux/macOS portable bundles (25 Dec)

- Zero-Docker portable bundles for Linux x64 (`Abrir-Financas.sh`/`.desktop`) and macOS arm64 (`Abrir-Financas.command`) at parity with Windows: pinned Node 24 with verified SHA-256, data outside the program folder (XDG/Application Support/`%APPDATA%`), 0700/0600 permissions and `+x` preserved in `.tar.gz`, 3 `better_sqlite3.node` barriers (native runner, ELF/Mach-O/PE header, embedded-Node smoke) and foreign-OS prebuilds excluded. Family guides PT-PT/EN and native jobs in the `packaging/release/` draft. No bump, deps, APK or sync.

### Release v1.2.0 PR1: artefact names and guards (25 Dec)

- Official artefacts use `financas-app-v<ver>-<os>-<arch>[-portable|-desktop].*`; legacy builder names are renamed by `flatten-release`, which now accepts `.tar.gz` (preserving `+x`), rejects the debug APK from official releases and regenerates a deterministic `SHA256SUMS.txt`. Rerunning `publish-release` deletes obsolete assets before `--clobber` upload. Draft release workflow: native runners (Windows/Linux x64, macOS arm64), no Android job (phone via PWA + Tailscale).

### Matching engine foundation: migration v3, normalizer and entity aliases (25 Dec)

- Migration v3 (additive, transactional, verified `.pre-v3.bak` snapshot, full rollback, per-account COUNT/SUM invariants and integrity check) adds `detected_kind`/`classification_reason`/`auto_run_id`, people `default_category_id`/`entity_role`, rule origin/pause/counters and the `automation_runs`, `entity_aliases`, `transaction_links` and `classification_feedback` tables — without duplicating v1 `normalized_key`/`payment_method`/`confidence`. Persisted confidence is always integer 0-100 (legacy 0..1 normalized at the boundary). Linked pairs backfill into `transaction_links` deduplicated, orphans/asymmetric pairs and generic/ambiguous aliases are reported in `audit_log`, never guessed or deleted. Database invariant: `SUM(allocated_cents) <= ABS(amount)` per source (single-effect contract for PR2, no double deduction with REFUND/debts). Canonical PT description normalizer (incl. wallet top-ups and IBAN) and `entityAliasService` with ambiguous/generic rejection. Docs: `docs/correspondencias[.pt].md`.

### Safe automation: review only exceptions (25 Dec)

- Organize gains **Automate now**: only category suggestions at >=95% confidence, unambiguous, sign-compatible, uncategorized, unlocked and below €1,000 are applied in one atomic batch with Undo; large, locked, ambiguous and uncertain transactions stay as exceptions with counted reasons. Known merchants reach the threshold only when consistent history agrees; no categories are created and lower-evidence person/tag changes are not bundled in. Learning future rules is opt-in and capped at 25 new rules per batch. The same safe pass runs once after a statement import/batch (learning off). New `POST /api/v1/automation/run-safe` (reauthenticated session, OpenAPI documented), Ui* button/checkbox, PT-PT/EN.

### Design system on Planning and People/Debts + frontend tests (23 Dec)

- Planning and People/Debts (views + subcomponents) migrated to the Ui* templates: zero raw `<table>`/`<button>`/`<input>`/`<select>` in that scope (before 3/78/29/17, 185 Ui* uses after), subcomponents under 300 lines (recurring/bills panels and person summary/transactions/debts extracted), people modals on `UiModal`, tables on `UiDataTable` with sortable headers/captions, forecast/profile metrics on `UiMetricCard` with scope subtitles (all-time where applicable) and uniform batch selection (`useBatchSelection`) in settlement suggestions and transaction linking. Base look, themes and PT-PT/EN unchanged.
- Frontend test suite with Vitest + Vue Test Utils + jsdom (dev-only, exact-pinned versions, no native addons): Ui* components, batch selection and PT-PT/EN formatting/metric labels, run with `npm run test:frontend`. The prepared `packaging/ci/ci.yml` runs it in CI; the active workflow only gains it when the owner moves that file over `.github/workflows/ci.yml`.

### Design system on the main views and onboarding (23 Dec)

- Transactions, Analysis and Home (views + subcomponents) migrated to the Ui* templates (`UiDataTable`, `UiButton`, `UiInput`, `UiSelect`, `UiCheckbox`, `UiModal`, `UiCard`, `UiBadge`, `UiMetricCard`, `UiSegmentedControl`, empty/loading/error states): zero raw `<table>`/`<button>`/`<input>`/`<select>` in that scope (before 7/66/28/24), subcomponents under 300 lines (Analysis insights/filters/categories/people and the entity-backlog logic extracted), with no change to the base look, themes or accessibility panel and no new dependencies.
- WCAG AA in the Ui* set: segmented controls as a `radiogroup` with arrow/Home/End keys, modal focus trap with Escape blocked while submitting and a labelled close button, fields with accessible labels/errors and exposed focus for shortcuts, table caption and sortable headers with `aria-sort`.
- Home with an empty database shows a light 3-step onboarding (import statement → link transfers → organise the 10 largest groups), persistently dismissible and never blocking navigation. Fix: the internal-transfers modal never opened (missing `open`).

### API-first v1, modular OpenAPI and stats SQL (23 Dec)

- The UI now calls only `/api/v1/...` (single door in `runtimeConfig.js`; a grep test proves zero unversioned frontend requests). The unversioned `/api/...` prefix stays as a documented backward-compatible alias for old clients; `read` tokens still only get aggregates under `/api/v1`.
- OpenAPI 3.1 moved out of `app.js` into modular `backend/src/docs/openapi.js` and expanded to every mounted route (181 operations) with errors, cookie/session-token/bearer auth and per-operation `x-min-scope` (`read`/`write`/`admin`/`session`; admin never for agents, bulk/destructive operations require a reauthenticated session). A test compares the contract against the real routers and the token-scope authorization.
- `statsService` (~740 lines) split into small modules (`services/stats/`: effects, transfers, aggregates, audit); overview heavy aggregations now run as parametrized SQL (mode/dates/accounts/excluded internal pairs are always parameters, currency normalized once per account). Metrics unchanged: identical reconciliation hash before/after on a rich dataset, hand-checked totals in tests, and 60k-transaction overview stays green (~0.5s locally, slightly faster than before).

### Triage queues and balance confirmation UI (23 Dec)

- Organize now opens with clean triage in 4 queues with honest counters and cent impact: To Categorize (uncategorized groups), Transfers to Link (likely internal pairs plus unpaired TRF, which still counts in totals), Quarantine & Duplicates, and person/tag Enrichment collapsed by default. The main counter only counts real action (distinct transactions in queues 1-3 plus quarantined items); enrichment, including tag-only suggestions, never inflates it. New API: `GET /api/v1/automation/triage`, `POST /api/v1/automation/triage/classify-preview` (affects-count and optional-rule preview, changes nothing) and `POST /api/v1/automation/triage/classify-group` (classifies a whole 200+ group in one click, server-side ids, `expected_count` guard, rule creation strictly opt-in, atomic undo via the existing organization batch undo). The group backlog modal also stopped creating rules by default.
- Confirm Balance with the Bank in Accounts and Organize consumes the existing checkpoint endpoints: enter the bank balance and date, see the per-interval divergence and reconciled state, with recent checkpoint history. Triage and balance UI are built only from the Ui* design-system templates (batch list/toolbar, modal, badge, button, empty/error states), mobile-first, PT-PT/EN.

### Balance checkpoints, manual lock and undo conflicts (23 Dec)

- Migration 2 adds `transactions.updated_at` and `account_balance_checkpoints`, migrating each account's statement balance/date/max transaction id into checkpoint history (`accounts.statement_*` stays as the latest-checkpoint mirror for existing balance calculations). New API: `GET/POST /api/v1/accounts/:id/checkpoints` lists/creates checkpoints with per-interval divergence in cents (checkpoint balance minus expected from the previous checkpoint plus included movements; first interval from the initial balance). Statement imports record checkpoints automatically.
- Imports and automation never create categories automatically: a known merchant only categorizes when the category already exists, otherwise the transaction stays uncategorized (`category_id` NULL) for review. Rules/auto-organize only touch transactions with `category_id IS NULL AND is_locked = 0`.
- Manual classification edits (single, bulk, confirmed suggestions, manual links) set `is_locked = 1` and `classification_source = 'manual'` (existing lowercase values kept). Batch actions record `after_json`; undoing a batch that was edited afterwards returns `409 UNDO_CONFLICT` and only proceeds with explicit `force: true` (the UI asks for confirmation first).

### Versioned migrations foundation (23 Dec)

- Database migrations are now versioned (`user_version`), additive and transactional with a verified pre-migration backup file and full rollback on failure. Migration 1 adds auditable classification fields (`payment_method`, `normalized_key`, `classification_source`, `confidence`, `is_locked`, `review_status`) with derivable backfill only, and extends `audit_log` with `after_json`. Categories stay flat; refunds/debts unchanged.

### Unpaired TRF counts again (23 Dec)

- Fix: uncategorized `TRF` without a symmetric pair is a payment method, not income/expense nature, and counts in totals/reports again (excluding it created a false -160k balance). Only detected/linked internal pairs are excluded; unpaired TRF stays flagged for review.

### Internal transfers batch linking (23 Dec)

- Internal transfers now open a review list with confidence per pair: batch-select by threshold (≥80/85/95%), all or none, confirm and link the selected pairs (undoable); plain `TRF` counts as a transfer hint.

### Design system and batch template library (23 Dec)

- Reusable UI library (`components/ui`: buttons, inputs, modal, cards, badges, alerts, empty/loading/error states, data table, batch toolbar/list) with spacing/typography/radius/shadow tokens, documented in `docs/design-system.md` including future templates. Uniform batch selection (`useBatchSelection` + `UiBatchToolbar`) now powers possible duplicates and the entity backlog, which can select groups and apply a batch or newly created category, creating entities/rules in batch with partial-failure reporting.

### Auto-lock counts real activity (23 Dec)

- Auto-lock no longer locks the page during active use: real interaction (click, key, touch, scroll) sends a throttled activity heartbeat that resets the inactivity clock, even without other API calls. Polling alone still does not keep the session alive, and a heartbeat never unlocks an already locked session.

### Duplicate batch selection by confidence (23 Dec)

- Possible duplicates can now be batch-selected, and the batch can also keep both transactions (dismiss all selected pairs, undoable), not only delete one of each pair. System shows a visible Automatic lock section with presets including Never and a separate save for the inactivity time.
- Possible duplicates can now be batch-selected by confidence threshold (≥80%, ≥85%, ≥95%, with counts), all, or none; every pair has a batch checkbox, not only ≥95% exact ones. Deleting the batch confirms first, with an extra warning when it includes pairs below 95% confidence, and can be undone.

### Organization suggestions fix (23 Dec)

- Applying all selected suggestions no longer loops on "suggestions changed" when low-confidence items are included. Positive purchases (refunds/reversals) no longer get expense-category suggestions, and BK store codes (Burger King) are suggested as dining instead of inheriting a wrong history category. Initial categorization now get-or-creates categories, so importing many files no longer fails with a UNIQUE categories.name error on accented category names.

### Appearance customization (23 Dec)

- Appearance panel gains main colour palettes (green/blue/purple/orange/pink, AA contrast in light and dark) and content width (narrow/normal/wide), persisted on the device alongside theme/density/text size.

### Family onboarding import (23 Dec)

- Importing a bank statement never lands in Cash by default: no account is preselected, "create/use detected account" is on by default with a clear confirmation of the destination, and the backend refuses a detected bank statement into a cash account. Duplicate/overlap warnings explain quarantine in plain words. Known Portuguese merchants/entities are categorized automatically on first import, even with no rules yet.

### Calmer UI and import access (23 Dec)

- Import statement is now a visible button in Transactions and in More → Data and system; sections regrouped. Lock button in the header locks the session with the PIN (or leads to System to set one). Portuguese labels say Entradas instead of Receitas. Analysis is calmer: calculation audit and per-person summary start collapsed and totals scope is shown once.

### Delete database fix (23 Dec)

- Deleting the database now asks for the PIN every time, in that
  request: a re-authentication from the last 5 minutes no longer
  covers it. Wrong PIN re-prompts; nothing is deleted.
- Deleting the database works again under Docker: the container's bridge
  gateway address is accepted in container-local-only mode (port published
  only on host loopback, no forwarded headers, loopback Host/Origin;
  session + PIN still required). The PIN prompt now comes before
  the local-only check, and success/error feedback shows next to the
  delete button instead of only in the page-top banner.

### Scoped API access (22 Dec)

- API tokens with `read`/`write`/`admin` scopes for agents and scripts:
  `Authorization: Bearer fin_…`, hash-only storage, shown once, expiry and
  individual revocation, per-token rate limit and usage log. `read` sees
  only `/api/v1` aggregates; `write` cannot delete or touch
  auth/vault/security/backup/import; sensitive/bulk operations still need a
  re-authenticated session. Managed in More → System; contract in
  `docs/api.md` and `GET /api/v1/openapi.json`.

### Backend audit fixes (22 Dec)

- Security: deleting the database now requires a real loopback socket;
  step-up re-authentication also covers automation, bulk edits, bulk
  settlements, destructive undos and cascading deletes; `/health` and
  `/auth/status` expose only the minimum; the `/api/v1` alias shares the
  rate limit with `/api`; Recovery Keys gain a checksum (legacy keys still
  work); database deletion also removes preserved backup keys and
  plaintext restore rollback/staging files.
- Money correctness: retroactive transactions created after a statement
  now move the balance; merging accounts with a statement no longer loses
  or duplicates money (undo restores both statements); restore blocks
  writes (503) instead of losing concurrent changes; undoing deletes
  restores transaction links and references (debts, bills, goals, …).
- Multi-currency: headline totals are EUR-only with per-currency splits
  and warnings across stats, reports/CSV, budgets, forecast, insights,
  investments and net-worth snapshots (components now sum to the total);
  imports skip rows in a different currency than the account.
- Validation: malformed input returns 400 instead of 500, realistic caps
  on loan term/recurring interval/forecasts, debt/settlement integrity,
  validated transaction linking, rule application only fills empty fields
  and is undoable, recurring dates keep their anchor day, impossible
  dates (31/02) are skipped per row instead of rejecting the file.
- Tests: each test file runs against its own temporary database, so the
  backend suite is deterministic and no longer touches the default DB.

- Actionable lists everywhere: insights, forecast alerts/events, budgets and
  goal contributions now link to or act on the underlying records; goals,
  loans and net-worth items can be edited, not just created/deleted.
- Auto-organize and auto-link transfers ask for confirmation first; totals
  state their scope/period, buttons carry contextual aria-labels, and
  Portuguese text no longer leaks into English mode.
- "Today" uses the local timezone (never UTC); only the active language
  dictionary is downloaded (lazy PT/EN chunks).

- Backup moved out of Organize into More → System ("Backup and security");
  the old Organize backup route (`/organizar?tab=BACKUP`, plus `/backup`)
  redirects there. Organize now only has Import, Cleanup, and
  Accounts/categories/rules.
- Clearer navigation labels (no more "Structure & Engine"/"Rules 2.0";
  the System page title now matches the navigation), one shared
  "More" route list for sidebar and mobile navigation, and smaller
  frontend files (Transactions and System/Organize views split into
  components/composables) with no behaviour change.
- Faster dashboard/organize (badge no longer blocks the server).
- Actionable duplicate and recurring-payment review, with undo.
- Internal transfers excluded from income/expense totals; calculation audit panel.
- Import confirmation preview (account, period, totals, balances, duplicates).
- Anonymized diagnostic export and a guarded delete-database danger zone.
- Modals block double-submit and show save errors inside the modal; import preview goes stale (import blocked) when account/profile/mapping changes; destructive buttons meet AA contrast in dark theme.
- Assisted cleanup: merge duplicate accounts/people/categories/tags, exact-duplicate batches, unused/duplicate rules, similar-name suggestions with confirmation.

## 1.1.4 — 2026-12-20

- First published download-and-open release: Windows portable zip, desktop
  installers (Windows/macOS/Linux), Android APK (debug/sideload) and
  `SHA256SUMS.txt`. Builds are unsigned.
- Calm 5-destination interface (Home, Transactions, Organize, Analysis, More),
  sortable tables, persistent sessions, PIN lock screen.
- Web/PWA, desktop (Tauri) and mobile (Capacitor) shells sharing one UI;
  the database stays on the PC/server.

## 1.0.0 — 2026-12-18

- Local-only personal finance: universal statement import (CSV/TSV, XLS/XLSX,
  OFX/QFX, QIF, MT940, Santander PDF), quarantine and anti-duplicates.
- Encrypted backups and recovery kit, local authentication with pairing,
  optional encrypted vault, bilingual EN + PT-PT interface.
- Docker one-click installers and GHCR image.
