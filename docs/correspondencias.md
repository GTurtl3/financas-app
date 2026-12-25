# Matching engine — PR1 (migration v3, normalizer and aliases)

Foundation for automating financial matching so the user does not have
to categorize everything by hand. This PR only builds the base; the
matching graph and real-vs-gross metrics are PR2.

## Migration v3

- Additive and transactional, with a verified `.pre-v3.bak` snapshot
  before migrating an existing database and full rollback on failure.
- It does not duplicate what already existed: `normalized_key`,
  `payment_method` and `confidence` come from v1. New in v3:
  `detected_kind`, `classification_reason` and `auto_run_id` on
  `transactions`; `default_category_id` and `entity_role` on `people`;
  origin, pause and counters on `categorization_rules`; and the
  `automation_runs`, `entity_aliases`, `transaction_links` and
  `classification_feedback` tables.
- Invariants checked inside the migration: per-account `COUNT` and
  `SUM(amount)` identical before/after and `PRAGMA integrity_check` ok.
- Persisted `confidence` is always an integer **0–100**. Legacy 0..1
  fractions are normalized at the boundary (0.95 → 95) and future
  out-of-scale writes are corrected.
- Backfill: `linked_transaction_id` pairs become `transaction_links`
  (`INTERNAL_TRANSFER`, deduplicated both ways). Orphans and asymmetric
  pairs are reported in `audit_log` (`migration_v3_backfill`) without
  deleting data. `people.match_keywords` becomes `entity_aliases`;
  generic patterns (e.g. `COMPRA`) or ambiguous ones (two owners) are
  rejected and reported, never guessed.

## Single-effect rule (contract for PR2)

One effect source per transaction: `transaction_links` records the
match, but deduction from totals belongs to a single layer. Never
deduct twice for the same transaction (e.g. a reimbursement link plus
`REFUND`/debts). Database-enforced invariant:
`SUM(allocated_cents) <= ABS(amount)` of the source, per source
transaction and excluding rejected links.

## Normalizer and aliases

- `canonicalDescription()` returns the normalized key, payment method
  (existing lowercase domain, including `topup` for
  Revolut/Moey/Curve/Wise), description kind and PT IBAN when present.
- `entityAliasService`: adding an alias validates generic/ambiguous;
  resolving a description only returns an entity with a single owner.
