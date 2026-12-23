# API v1 — acessos por âmbito

Contrato para o agente local e scripts. A UI usa a mesma API.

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
| `write` | Ler e registar (GET/POST/PUT/PATCH), sem DELETE e sem auth/Cofre/segurança/backup/importação. |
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
