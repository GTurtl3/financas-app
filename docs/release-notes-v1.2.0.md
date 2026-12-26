# FinançasApp v1.2.0

Download, extract and open — no Docker or terminal needed.

| System | File |
|---|---|
| Windows x64 | `financas-app-v1.2.0-windows-x64-portable.zip` |
| Linux x64 | `financas-app-v1.2.0-linux-x64-portable.tar.gz` |
| macOS arm64 | `financas-app-v1.2.0-macos-arm64-portable.tar.gz` |
| Home server | `ghcr.io/gturtl3/financas-app:1.2.0` |

## Highlights since v1.1.4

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
