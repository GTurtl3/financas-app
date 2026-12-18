# Windows installer — assessment and path

🌐 **English** · [Português (PT-PT)](instalador-windows.md)

Goal: double-click, no Node/npm, data in `%APPDATA%\FinancasApp`, updates
without losing data. Real constraint on David's PC: **Smart App Control
(SAC)** blocks unsigned binaries and has no per-app exception.
We don't promise to bypass SAC and don't recommend disabling it (once
disabled, it only comes back with a Windows reset).

| Route | Size | Signing/SAC | Effort | Verdict |
|---|---|---|---|---|
| **Docker** (delivered) | ~200 MB image | not applicable | done | **guaranteed route today** |
| Portable bundle: official Node + app | ~80–120 MB zip | `node.exe` signed, but `better-sqlite3.node` isn't → SAC may block | scaffold delivered (`scripts/package-windows.mjs`) | test on the PC; if blocked, not a route |
| Electron | ~150 MB+ | unsigned installer/app → SAC/SmartScreen block | medium | only with a certificate |
| Tauri | ~10–20 MB + Node sidecar | same without a certificate; native sidecar too | high (Rust) | only with a certificate |
| Signing certificate (OV/EV or Azure Trusted Signing) | — | solves SAC/SmartScreen | annual cost + identity | David's call if he wants a real installer |
| Migrate `better-sqlite3` → `node:sqlite` (Node ≥22) | bundle with no native modules | only signed Microsoft/Node binaries | refactor + tests | **best future path** for a bundle/installer without a certificate |

## What is delivered

- `scripts/package-windows.mjs`: builds `dist-windows/FinancasApp/`
  (Node runtime, backend, built frontend, `Financas.bat`, DB in
  `%APPDATA%\FinancasApp`, loopback, opens the browser).
- `packaging/windows/ci-windows.yml`: CI workflow (build + bundle + zip as
  an artifact). The current integration lacks the `workflows` permission,
  so the file lives outside `.github/workflows/`; to enable it, move it to
  `.github/workflows/windows-bundle.yml` (a manual commit or new permission).
- Uninstall = delete the folder; data in `%APPDATA%` stays until you delete
  it by hand (deliberate: never lose finances in an uninstall).
- Auto-update: not included; updating = extract the new zip over the old
  (data lives outside the app folder).

## Recommended next step

Test the bundle on the PC (SAC decides in 1 minute). If it blocks: Docker
stays the official route and the next investment is the `node:sqlite`
migration, which removes the only native binary and makes a
bundle/installer viable.
