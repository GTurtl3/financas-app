# Segurança

🌐 [English](SECURITY.md) · **Português (PT-PT)**

A FinançasApp guarda dados financeiros pessoais **localmente**. O modelo de
ameaças assume: a app corre em loopback (ou atrás de uma rede privada como
Tailscale), sem contas de utilizador, e o sistema operativo/disco do
utilizador é a fronteira de confiança.

## Reportar uma vulnerabilidade

Não abras uma issue pública com detalhes exploráveis. Usa **GitHub →
Security → Report a vulnerability** (private vulnerability reporting) neste
repositório. Resposta best-effort de um projeto pessoal.

## O que já está mitigado

- Guard local: Host loopback/`ALLOWED_HOSTS` exato, Origin validada,
  `Sec-Fetch-Site: cross-site` rejeitado, `API_TOKEN` opcional (≥16 chars)
  exigido para bind fora de loopback.
- Porta Docker publicada só em `127.0.0.1`; contentor não-root.
- SQL parametrizado, uploads limitados (5 MB), Helmet, CORS estrito.
- Os backups (manual, automático e pré-restauro) são encriptados por
  omissão (envelope AES-256-GCM) com uma `backup.key` local fora de
  `backups/`; uma passphrase opcional acrescenta uma segunda forma de
  desencriptar. Exporta o Kit de Recuperação e guarda-o fora da máquina.
- Service worker da PWA nunca guarda respostas da API/dados.

## Limites conhecidos

- A BD SQLite só é encriptada em repouso com o Cofre opt-in ativo
  (AES-256-GCM + scrypt, envelope KEK/DEK, Recovery Key obrigatória
  mostrada uma vez, BD em memória enquanto desbloqueado, persistência
  atómica com geração anterior para corrupção). Sem o Cofre, usa
  encriptação de disco do SO. Esquecer a passphrase do Cofre e a Recovery
  Key é irrecuperável por desenho.
- Sessões locais por dispositivo (cookie HttpOnly, emparelhamento por
  código de uso único, revogáveis, PIN opcional). As sessões persistem
  após reiniciar, até 30 dias; só o hash SHA-256 de cada token é guardado
  (`auth-sessions.json`, 0600) e a reautenticação para operações
  sensíveis não sobrevive ao reinício. Quem tem acesso ao
  disco/volume consegue gerar um código de arranque — o SO continua a ser
  a fronteira de confiança. Não exponhas à internet aberta nem faças
  port-forwarding.

## Supply chain e atualizações

- Node 24 LTS; imagem base Docker pinada por digest; contentor não-root,
  `cap_drop: [ALL]` + `cap_add: [CHOWN, DAC_READ_SEARCH, SETUID, SETGID]` (o entrypoint corrige o ownership do volume e larga para `node`; a app nunca corre como root), `no-new-privileges`, rootfs read-only (escrita só
  no volume `/data` e tmpfs `/tmp`).
- GitHub Actions pinadas por SHA; Dependabot agrupado (npm, Docker,
  Actions); CodeQL; imagem GHCR com attestation de provenance e
  assinatura Cosign keyless (verificar com `cosign verify`).
- Atualizar: correr o instalador outra vez / `docker compose pull`; o
  volume de dados nunca é apagado. Verificar `SHA256SUMS.txt` nos bundles.
- Branch protection recomendada para `main` (definição do dono, repo
  solo): exigir PR + check CI, bloquear force-push/apagar, sem 2.º reviewer.

## Verificar checksums da release

Descarregar o `SHA256SUMS.txt` junto ao bundle e, nessa pasta:

```powershell
# Windows PowerShell: comparar com a linha do teu ficheiro
Get-FileHash .\financas-app-v1.2.0-windows-x64-portable.zip -Algorithm SHA256
```

```bash
# Linux
sha256sum -c SHA256SUMS.txt
# macOS
shasum -a 256 -c SHA256SUMS.txt
```

## Rollback de um upgrade

1. Parar a app/contentor. Guardar uma cópia da pasta de dados atual.
2. Na pasta de dados, afastar os ficheiros atuais da base de dados (o
   `.sqlite` mais eventuais `-wal`/`-shm` — nunca apagar só um deles).
3. Copiar o `.pre-v<N>.bak` verificado, criado antes da migração, para o
   nome da base de dados, sem `-wal`/`-shm` ao lado.
4. Arrancar a versão anterior e confirmar os dados; se algo parecer
   errado, restaurar antes a partir de um backup encriptado v2 + Recovery Kit.
