# Instalar e atualizar sem perder dados (portátil)

Sem Docker nem terminal. Escolhe o ficheiro do teu sistema na release:

| Sistema | Ficheiro | Abrir |
|---|---|---|
| Windows x64 | `financas-app-v<versão>-windows-x64-portable.zip` | Duplo clique em `Financas.bat` |
| Linux x64 | `financas-app-v<versão>-linux-x64-portable.tar.gz` | Duplo clique em `Abrir-Financas.sh` (ou no `.desktop`) |
| macOS arm64 (Apple Silicon) | `financas-app-v<versão>-macos-arm64-portable.tar.gz` | Duplo clique em `Abrir-Financas.command` |

No telemóvel usa a PWA ligada por Tailscale HTTPS ao computador de casa
(ver `telemovel.md`); não há APK na release oficial.

## Onde ficam os dados

Sempre **fora** da pasta do programa, por isso atualizar é substituir a
pasta extraída — os dados não são tocados:

- Windows: `%APPDATA%\FinancasApp`
- Linux: `${XDG_DATA_HOME:-~/.local/share}/financas-app`
- macOS: `~/Library/Application Support/financas-app`

Base de dados, Cofre, backups e chaves vivem aí. Faz backup encriptado
antes de atualizar e guarda o Kit de Recuperação fora do computador.

## Verificar o download

Compara o SHA-256 do ficheiro com o `SHA256SUMS.txt` da release
(`sha256sum <ficheiro>` em Linux, `shasum -a 256 <ficheiro>` em macOS,
`Get-FileHash <ficheiro>` em PowerShell).

## Avisos do sistema (builds sem assinatura paga)

- **Windows SmartScreen:** "Mais informações" → "Executar mesmo assim".
  Se o **Smart App Control** bloquear, não o desligues: usa a via Docker.
- **macOS Gatekeeper:** Definições do Sistema → Privacidade e Segurança →
  **Abrir mesmo assim** (macOS Sequoia incluído).
