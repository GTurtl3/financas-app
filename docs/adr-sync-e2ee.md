# ADR: E2EE sync — paused

**Status:** paused (2026-12-25). Do not open sync PR 1 in this cycle;
the focus is closing the `v1.2.0` release.

## Context

An opt-in end-to-end encrypted (E2EE) sync was designed: encrypted
snapshot plus an append-only operation log with a hybrid logical clock
(HLC), a blind server storing only unreadable blobs, and keys only on
the devices.

The prior audit (Rule Zero) confirmed a scope gap: desktop (Tauri) and
mobile (Capacitor) are thin clients without a local database. As
designed, sync would only link instances with local SQLite (PC↔PC /
PC↔server) and would not by itself give phone access with the PC off.

## Decision

- Pause E2EE sync. Phone access is solved with an always-on second
  Linux laptop + Tailscale Serve, with no new distributed complexity.
- Resume only when the PC↔PC scope makes sense, or in v2.0 with a local
  database on the phone using the same protocol.

## Design recorded for resuming

- **Phase 1 scope:** instances with local SQLite (PC↔PC / PC↔server).
  A local mobile database is a v2.0 requirement, not this phase.
- **Operation capture:** generic SQLite triggers per table, with a
  mandatory anti-echo guard — they only fire with
  `WHEN (SELECT is_applying FROM sync_state WHERE id = 1) = 0`, inside a
  transaction — and no JS user-defined functions (UDFs) in triggers:
  they write only light staging (`entity_type`, `entity_sync_id`,
  `op_type`, `payload_json`) and JS assigns `op_id` + HLC. This keeps
  full compatibility with plain SQLite and a future `node:sqlite`.
- **Undo:** undoing an already-synced operation emits an inverse
  operation with a new, higher HLC; it never rewrites the past, or
  devices diverge. The same applies to conflict resolution.
- **Cryptography:** inherit from `vaultCrypto.js` (AES-256-GCM, KEK/DEK
  envelope, scrypt), adding HKDF per `epoch` and strict AAD. Do not
  inherit from `backupCrypto.js` (weaker parameters, no AAD).
  Cryptographic code is never delegated and requires line-by-line
  review before merging.
- **Conflicts:** last-write-wins per field, with the losing value kept
  for review; `is_locked = 1` always beats automatic classifications;
  conflicts on amount, account or date are always flagged.
- **Tombstones** kept for 90 days; a device offline beyond the window
  rebases from the latest snapshot.
- Sync is not backup: local encrypted backups stay independent.
