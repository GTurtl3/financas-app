# Spike: `node:sqlite` vs `better-sqlite3` (PR5)

Reproduzir: `node scripts/spike-node-sqlite.mjs` (Node 24.22.1, 2026-12-18).

## Resultados

| Verificação | `node:sqlite` | `better-sqlite3` 13.2 |
|---|---|---|
| `prepare().run/get/all`, `exec` | ✅ | ✅ |
| `serialize()` / `deserialize()` | ✅ roundtrip OK (20 000 linhas) | serialize ✅ |
| `db.pragma()` | ❌ em falta | ✅ |
| `db.transaction(fn)` | ❌ em falta | ✅ |
| `db.backup(path)` (backup consistente online) | ❌ em falta | ✅ |
| Inserir 20 000 linhas (tx manual) | 19,4 ms | 33,0 ms |
| Select de 20 000 linhas | 18,5 ms | 15,0 ms |

## Impacto neste código

A app usa `db.pragma` (9×), `db.transaction` (24×) e `db.backup`
(backups consistentes, PR3) — nenhum existe no `node:sqlite` do
Node 24. Há alternativas (`PRAGMA` via `prepare`, `BEGIN/COMMIT`
manual, `VACUUM INTO` para backups), mas cada uma toca caminhos
críticos (migrações, restauro, backups encriptados) e o
`node:sqlite` continua experimental no Node 24 (pode mudar sem
garantias semver).

## Decisão (checkpoint)

**Não migrar agora.** A performance é comparável e o
serialize/deserialize funciona — o que mantém o futuro Cofre (PR6)
viável — mas as APIs em falta e o estado experimental fazem o risco
superar o benefício hoje, sobretudo porque o `better-sqlite3` 13.2 já
traz prebuilds Node 24 (a dor original desapareceu). Rever quando o
`node:sqlite` sair de experimental ou ganhar helpers
`backup`/`transaction`; o script do spike fica como verificação.
