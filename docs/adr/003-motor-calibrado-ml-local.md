# ADR 003 — Motor calibrado risco/valor + ML local + backtest

- Data: 2026-12-26
- Estado: Aceite
- Âmbito: categorização automática (PR3)

## Contexto

O teto plano ≥95%/<€1.000 bloqueava salários e taxas determinísticas
e deixava passar comerciantes grandes com histórico fraco. Sem
backtest, não havia medida de precisão antes de automatizar.

## Decisão

- Confiança calibrada Laplace (teto 95) para consenso histórico;
  regra explícita 98; margem Top1–Top2 <15pp = ambíguo (exceção).
- Naive Bayes/TF-IDF em JS puro sobre movimentos `is_locked`,
  teto rígido 84 sozinho: pré-preenche exceção, nunca auto-aplica.
  Zero dependências novas, zero dados fora do PC.
- Matriz risco/valor por classe económica substitui o teto plano
  (ex.: taxa/ATM ≥92 até €250; salário ≥95 sem teto; comerciante
  ≥€500 nunca auto por comerciante; flag do cliente ignorada,
  decisão manual nas exceções).
- `POST /automation/apply` com `apply_all`: piso do servidor de
  80% de confiança. Baixar o piso exige `manual_confirmation: true`
  + `expected_total` (seleção manual revista, step-up e undo);
  itens explícitos selecionados à mão não mudam.
- Circuit breaker: lote >200 movimentos ou >€10.000 de impacto
  não-transferência devolve `NEEDS_CONFIRMATION` (dry-run) até
  `confirm=true` com `Idempotency-Key`.
- API `/api/v1/automation/{run,exceptions,group-decision,backtest,
  metrics,runs/{id}/undo}`; run/group-decision/undo exigem sessão
  reautenticada (step-up), tokens `read` não chegam.
- Backtest temporal 70/30 sobre bloqueados; <30 devolve
  `INSUFFICIENT_LOCKED_DATA` + dry-run coverage por camada.
- Auto-pause: regra com ≥2 correções nas últimas 20 (ou >10% com
  ≥5) passa a `auto_apply_enabled=0`, `HIGH_CORRECTION_RATE`.

## Alternativas rejeitadas

- ML externo/cloud: viola local-only e privacidade.
- Biblioteca ML npm: dependência nova sem necessidade (NB é ~50 linhas).
- Subir teto ML acima de 84: erro em massa sem evidência determinística.

## Consequências e segurança

- `is_locked`/categorizados intocáveis; undo atómico existente com
  409 se editado depois; execuções registadas em `automation_runs`.
- UI "só exceções" fica para o PR4; este PR é motor + API.
