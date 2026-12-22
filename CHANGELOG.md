# Changelog

All notable changes to FinançasApp. Versions follow the GitHub releases.

## Unreleased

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
