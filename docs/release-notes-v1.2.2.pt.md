# FinançasApp v1.2.2

Descarregar, extrair e abrir — sem Docker nem terminal.

| Sistema | Ficheiro |
|---|---|
| Windows x64 | `financas-app-v1.2.2-windows-x64-portable.zip` |
| Linux x64 | `financas-app-v1.2.2-linux-x64-portable.tar.gz` |
| macOS arm64 | `financas-app-v1.2.2-macos-arm64-portable.tar.gz` |
| Servidor caseiro | `ghcr.io/gturtl3/financas-app:1.2.2` |

## Destaques desde a v1.1.4

- Primeira release publicada da linha 1.2.x: as tags v1.2.0 e v1.2.1
  falharam no workflow de release (zip Windows e imagem `macos-14`
  retirada pelo GitHub) e não foram movidas nem recriadas; a v1.2.2
  corrige ambos (`macos-15`).

- Bundles portáteis zero-Docker para Windows/Linux/macOS, com dados fora
  da pasta do programa: substituir o programa preserva tudo.
- Automatização segura (rever só exceções), fundação de
  correspondências/migração v3, filas de triagem, API-first `/api/v1`,
  UI em design system e onboarding, mais muitas correções de auditoria.
- Smoke de utilizador limpo e upgrade/rollback desde a v1.1.4 provados
  em testes.

## Atualizar desde a v1.1.4

Substituir só a pasta do programa (ou fazer pull da imagem nova). As
migrações criam um `.pre-v<N>.bak` verificado junto à base de dados antes
de a alterar; ver rollback em `SECURITY.pt.md`. Verificar os ficheiros
com o `SHA256SUMS.txt`.

Os builds não são assinados: SmartScreen/Smart App Control e Gatekeeper
podem avisar ou bloquear. O telemóvel usa a PWA via Tailscale HTTPS —
não há APK oficial nesta release e o sync E2EE continua pausado (ver ADR).
