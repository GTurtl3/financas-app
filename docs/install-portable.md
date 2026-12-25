# Install and update without losing data (portable)

No Docker, no terminal. Pick your system's file from the release:

| System | File | Open |
|---|---|---|
| Windows x64 | `financas-app-v<version>-windows-x64-portable.zip` | Double-click `Financas.bat` |
| Linux x64 | `financas-app-v<version>-linux-x64-portable.tar.gz` | Double-click `Abrir-Financas.sh` (or the `.desktop`) |
| macOS arm64 (Apple Silicon) | `financas-app-v<version>-macos-arm64-portable.tar.gz` | Double-click `Abrir-Financas.command` |

On your phone use the PWA over Tailscale HTTPS to your home computer
(see `phone.md`); there is no APK in the official release.

## Where your data lives

Always **outside** the program folder, so updating means replacing the
extracted folder — your data is untouched:

- Windows: `%APPDATA%\FinancasApp`
- Linux: `${XDG_DATA_HOME:-~/.local/share}/financas-app`
- macOS: `~/Library/Application Support/financas-app`

Database, Vault, backups and keys live there. Take an encrypted backup
before updating and keep the Recovery Kit off the computer.

## Verify the download

Compare the file's SHA-256 with the release `SHA256SUMS.txt`
(`sha256sum <file>` on Linux, `shasum -a 256 <file>` on macOS,
`Get-FileHash <file>` in PowerShell).

## System warnings (unsigned builds)

- **Windows SmartScreen:** "More info" → "Run anyway". If **Smart App
  Control** blocks it, do not turn it off: use the Docker route.
- **macOS Gatekeeper:** System Settings → Privacy & Security →
  **Open Anyway** (including macOS Sequoia).
