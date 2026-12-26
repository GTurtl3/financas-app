# FinançasApp v1.2.2

Download, extract and open — no Docker or terminal needed.

| System | File |
|---|---|
| Windows x64 | `financas-app-v1.2.2-windows-x64-portable.zip` |
| Linux x64 | `financas-app-v1.2.2-linux-x64-portable.tar.gz` |
| macOS arm64 | `financas-app-v1.2.2-macos-arm64-portable.tar.gz` |
| Home server | `ghcr.io/gturtl3/financas-app:1.2.2` |

## Highlights since v1.1.4

- First published release of the 1.2.x line: the v1.2.0 and v1.2.1 tags
  failed in the release workflow (Windows zip step and the retired
  `macos-14` runner image) and were not moved or recreated; v1.2.2
  fixes both (`macos-15`).

- Portable zero-Docker bundles for Windows/Linux/macOS with data outside
  the program folder, so replacing the program preserves everything.
- Safe automation (review only exceptions), correspondence/migration v3
  foundation, triage queues, API-first `/api/v1`, design-system UI and
  onboarding, plus many audit fixes.
- Clean-user smoke and v1.1.4 upgrade/rollback proven in tests.

## Upgrading from v1.1.4

Replace only the program folder (or pull the new image). Migrations create
a verified `.pre-v<N>.bak` beside the database before changing it; see
`SECURITY.md` for rollback. Verify downloads against `SHA256SUMS.txt`.

Builds are unsigned: SmartScreen/Smart App Control and Gatekeeper may warn
or block. Phone access is the PWA via Tailscale HTTPS — there is no
official APK in this release, and E2EE sync remains paused (see ADR).
