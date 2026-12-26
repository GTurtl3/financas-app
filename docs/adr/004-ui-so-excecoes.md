# ADR 004 — UI "só exceções" no Organizar

- Data: 2026-12-26
- Estado: Aceite
- Âmbito: categorização automática (PR4)

## Contexto

O motor calibrado, a fila de exceções, a decisão por grupo, o
backtest e o real vs. bruto existiam só como API (PR2/PR3). Sem UI,
o utilizador continuava a categorizar à mão nas listas antigas.

## Decisão

- Painel `ExceptionsPanel` no topo de Organizar → Limpeza &
  Automação, 100% componentes `Ui*`, mobile-first, PT-PT/EN.
- Fila de grupos ordenada por impacto € (cursor "carregar mais"),
  categoria sugerida pré-preenchida e botão **Decisão única**
  (`expected_count` protege contra grupo alterado entretanto).
  Grupos opacos (`OPACO:*`) mostram-se mas nunca aceitam decisão
  única — revisão movimento a movimento.
- Botão de execução calibrada; `NEEDS_CONFIRMATION` mostra banner
  com impacto e só aplica após confirmação explícita; última
  execução tem **Desfazer** (`runs/{id}/undo`).
- Cartões `UiMetricCard` real vs. bruto com período/definição:
  % despesas categorizadas, € por confirmar, entradas/despesas
  reais vs. brutas (todos os anos).
- Cartão de backtest: cold-start mostra cobertura estimada;
  ativo mostra precisão/recall/cobertura/falsos positivos.
- A UI consome só `/api/v1` existente; zero endpoints, schema ou
  dependências novos. Listas antigas (triagem/sugestões) mantêm-se
  abaixo do painel durante a transição.

## Alternativas rejeitadas

- Substituir já triagem/sugestões: risco de regressão sem uso real
  do painel novo; remoção fica para depois de validado.
- Decisão única também para opacos: adivinhar contraparte viola o
  fail-closed dos PR1–PR3.

## Consequências e segurança

- Step-up continua no backend (run/group-decision/undo); a UI não
  guarda segredos nem decide limiares — só apresenta e confirma.
- Vitest cobre fila/opaco, decisão única e circuit breaker.
