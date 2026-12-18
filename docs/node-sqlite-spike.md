# Spike: `node:sqlite` vs `better-sqlite3` (PR5)

Reproduce: `node scripts/spike-node-sqlite.mjs` (Node 24.22.1, 2026-12-18).

## Results

| Check | `node:sqlite` | `better-sqlite3` 13.2 |
|---|---|---|
| `prepare().run/get/all`, `exec` | ✅ | ✅ |
| `serialize()` / `deserialize()` | ✅ roundtrip OK (20 000 rows) | serialize ✅ |
| `db.pragma()` | ❌ missing | ✅ |
| `db.transaction(fn)` | ❌ missing | ✅ |
| `db.backup(path)` (consistent online backup) | ❌ missing | ✅ |
| Insert 20 000 rows (manual tx) | 19.4 ms | 33.0 ms |
| Select all 20 000 rows | 18.5 ms | 15.0 ms |

## Impact on this codebase

The app uses `db.pragma` (9×), `db.transaction` (24×) and `db.backup`
(consistent backups, PR3) — none exist in `node:sqlite` on Node 24.
Workarounds exist (`PRAGMA` via `prepare`, manual `BEGIN/COMMIT`,
`VACUUM INTO` for backups) but each touches critical paths
(migrations, restore, encrypted backups) and `node:sqlite` is still
marked experimental in Node 24 (may change without semver guarantees).

## Decision (checkpoint)

**Do not migrate now.** Performance is comparable and
serialize/deserialize works — which keeps the future Vault (PR6)
viable — but the missing APIs plus experimental status make migration
risk outweigh the benefit today, especially since `better-sqlite3`
13.2 now ships Node 24 prebuilds (the original pain is gone).
Revisit when `node:sqlite` leaves experimental status or gains
`backup`/`transaction` helpers; the spike script stays as the
regression check.
