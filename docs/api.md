# API v1 — acessos por âmbito

Contrato para o agente local e scripts. A UI usa a mesma API (API-first):
todos os pedidos da UI vão para `/api/v1/...` (porta única em
`frontend/src/services/runtimeConfig.js`). O prefixo `/api/...` sem versão
continua montado como **alias retrocompatível (deprecated)** para clientes
antigos — mesmos routers, mesmas regras; tokens `read` só têm agregados em
`/api/v1`. Clientes novos usam sempre `/api/v1`.

O contrato completo é OpenAPI 3.1 modular em `backend/src/docs/openapi.js`
(tabela de rotas + construtor), servido em `GET /api/v1/openapi.json`, com
cobertura de todas as rotas montadas (200 operações), erros
(`400/401/403/404/409/423/429/503`, schema `Error` com `code` estável),
autenticação por cookie de sessão (`financas_session`), header
`X-Session-Token` (shells nativas) ou token `Bearer fin_…` por âmbito
(`x-min-scope`: `read`/`write`/`admin`/`session` por operação; operações em
massa/destrutivas são `session` — step-up com sessão reautenticada, token
sozinho não chega, mesmo `admin`). Valores monetários em cêntimos inteiros.
`Idempotency-Key` só é honrada nas operações sensíveis (upload/batch de importação, restauro de backup, mutações do Cofre e apagar BD); nas restantes escritas é ignorada — repetir pode duplicar.

## Autenticação

```http
Authorization: Bearer fin_<token>
```

Cria acessos em **Mais → Sistema → Acessos API** (sessão reautenticada).
O token só aparece uma vez; no servidor fica só o hash SHA-256
(`api-tokens.json`, 0600, junto à base de dados). Cada acesso tem nome,
âmbito, validade opcional (1–365 dias) e revogação individual.
Uso registado em `api-usage.log` (sem token). Rate limit por token:
`read` 120/min, `write`/`admin` 60/min; tokens inválidos 20/15 min por IP.

## Âmbitos

| Âmbito | Pode |
|---|---|
| `read` | Só GET de agregados em `/api/v1`: `health`, `modules`, `openapi.json`, `stats/dashboard\|overview\|periods`, `net-worth/summary\|snapshots`, `insights[/annual]`, `reports/monthly\|annual\|irs\|subscriptions-cost`. Nunca movimentos crus nem exports. |
| `write` | **Lê dados completos** (movimentos/pessoas/contas) e regista (GET/POST/PUT/PATCH), sem DELETE e sem auth/Cofre/segurança/backup/importação/auditoria/CSV. Para agente só de leitura usa `read`. |
| `admin` | Tudo o resto. **Nunca para agentes.** Operações sensíveis/em massa continuam a exigir sessão reautenticada (step-up), mesmo com admin. |

`API_TOKEN` de ambiente (legado) equivale a `admin`.

## Exemplo (agente, read)

```bash
curl -H "Authorization: Bearer fin_..." http://127.0.0.1:3001/api/v1/stats/dashboard
curl -H "Authorization: Bearer fin_..." http://127.0.0.1:3001/api/v1/openapi.json
```

Erros: `401 API_TOKEN_INVALID`, `403 API_SCOPE_FORBIDDEN`, `429` rate limit.
Contrato OpenAPI 3.1 em `GET /api/v1/openapi.json`.

## Checkpoints de saldo

`GET /api/v1/accounts/:id/checkpoints` lista o histórico de saldos de
extrato da conta, cada um com `expected_balance_cents`,
`divergence_cents` (saldo do checkpoint menos o esperado no intervalo:
checkpoint anterior + movimentos incluídos entre os dois; no primeiro,
saldo inicial + movimentos incluídos até ele) e `is_reconciled`.
Valores em cêntimos inteiros.

`POST /api/v1/accounts/:id/checkpoints` cria um checkpoint manual
(`write`): `{ "balance_cents": 123456, "checkpoint_date": "2026-01-31" }`
(`max_tx_id` opcional; por omissão o maior id de movimento da conta).
A importação de extratos cria checkpoints `source: "statement"`
automaticamente; `accounts.statement_*` é o espelho do mais recente.

## Triagem (Organizar)

`GET /api/v1/automation/triage` devolve as 4 filas de triagem com
contadores e impacto em cêntimos: `uncategorized` (grupos sem
categoria, sem ids de movimentos), `transfers` (pares prováveis de
`internal-transfer-pairs` + TRF sem par), `quarantine_duplicates`
(quarentena pendente + pares duplicados) e `enrichment` (sugestões
só de pessoa/tag, `collapsed_by_default: true`). Listas têm teto de
200 itens com flag `*_truncated`; as contagens são sempre totais.
`main_action_count` conta só ação real: movimentos distintos das
filas 1-3 mais itens em quarentena — enriquecimento (incl. só-tag)
nunca entra.

`POST /api/v1/automation/triage/classify-preview`
`{ "entity_key": "...", "category_id": 1, "create_rule": false }`
não altera nada: devolve `affects_count`, total/impacto,
`incompatible_count` (sinal incompatível com a categoria) e, com
`create_rule: true`, `rule_preview` (regra existente ou nova e
quantos outros sem categoria apanharia hoje).

`POST /api/v1/automation/triage/classify-group`
`{ "entity_key": "...", "category_id": 1, "create_rule": false, "expected_count": 250 }`
classifica o grupo inteiro numa só transação (o servidor recalcula
os ids; `expected_count` divergente devolve `409`). A regra futura
só é criada/atualizada com `create_rule: true` (opt-in). Devolve
`batch_id` para `POST /api/v1/automation/undo/:batchId` desfazer
categoria e regra atomicamente. Operação em massa: exige sessão
reautenticada (step-up), como `/automation/apply`.

`POST /api/v1/automation/run-safe` `{ "learn": false }` automatiza
só categorias com confiança >= 95%, sem ambiguidade, sinal compatível,
`category_id IS NULL`, `is_locked = 0` e valor absoluto abaixo de
1000 EUR; nunca cria categorias e não aplica pessoa/tag de menor
evidência. Comerciante conhecido só chega ao limiar quando o histórico
consistente concorda; regra explícita e histórico muito consistente
também contam. `learn: true` é opt-in e aprende no máximo 25 regras
novas por lote (comerciantes repetidos, sem keywords genéricas).
Devolve `applied`, `remaining_uncategorized`, `exceptions`
(`below_threshold`, `ambiguous`, `large_amount`, `locked`, `deferred`)
e `batch_id` para Desfazer atómico. Corre também após importação
(uma vez no fim do lote, `learn: false`). Sessão reautenticada.

A UI **Confirmar Saldo com o Banco** (Contas e Organizar) consome
os checkpoints acima: cria checkpoint manual e mostra a
divergência do intervalo devolvida pela API.

`GET /api/v1/automation/category-recommendations` devolve preview de
categorias em falta inventadas a partir de grupos/entidades/recorrentes
sem categoria (nome PT/EN, motivo, movimentos/impacto em cêntimos e
categorias semelhantes). Não cria nem aplica nada.
`POST .../category-recommendations/confirm` exige `confirm: true` e
sessão reautenticada; aceita renomear (`name`), usar semelhante
(`existing_category_id`) e aplicar opcionalmente o lote recalculado no
servidor (`apply_transactions`, `expected_count`). Devolve `batch_id`
para `POST /automation/cleanup/undo/:batchId`. Rejeitar usa
`POST .../category-recommendations/dismiss` com `confirm: true`.

## Desfazer lotes (undo) e conflitos

Ações em lote registam o estado posterior em `audit_log.after_json`.
Desfazer um lote cujos movimentos foram editados depois devolve
`409` com `code: "UNDO_CONFLICT"` e não altera nada; repetir o pedido
com `{ "force": true }` desfaz mesmo assim (apaga a edição posterior).
Aplica-se a `POST /api/v1/audit/:id/undo`,
`POST /api/v1/transactions/bulk-undo`,
`POST /api/v1/transactions/auto-link-undo` e
`POST /api/v1/automation/undo/:batchId`. Registos antigos sem
`after_json` desfazem diretamente, como antes.

## English summary

Local API-first contract: the UI, the local agent and scripts all consume
`/api/v1/...`. The unversioned `/api/...` prefix stays mounted as a
**backward-compatible alias (deprecated)** for old clients — same routers,
same rules; `read` tokens only get aggregates under `/api/v1`. New clients
always use `/api/v1`.

Full contract: modular OpenAPI 3.1 in `backend/src/docs/openapi.js`, served
at `GET /api/v1/openapi.json`, covering every mounted route (181
operations), errors (`400/401/403/404/409/423/429/503`, `Error` schema with
stable `code`), device-session cookie (`financas_session`), `X-Session-Token`
header (native shells) or scoped `Bearer fin_…` tokens (`x-min-scope`:
`read` aggregates only / `write` without delete or sensitive areas /
`admin` everything else — **never for agents** / `session` reauthenticated
device session for bulk and destructive operations, where a token alone is
never enough). Money values are integer cents. Writes accept
`Idempotency-Key`. Scope limits: `read` 120/min, `write`/`admin` 60/min per
token. See the Portuguese sections above for checkpoints, triage and undo
conflicts (`409 UNDO_CONFLICT`, retry with `force: true` only after explicit
confirmation).
