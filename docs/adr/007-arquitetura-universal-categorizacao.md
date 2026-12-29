# ADR 007 — Arquitetura universal de categorização (plano Gemini auditado)

Data: 2026-12-28 · Estado: Aceite (fases) · Âmbito: categorização,
entidades/pessoas semelhantes, canais, métricas e revisão em lote
para qualquer conta/banco/moeda. JS puro + SQLite local, zero
dependências novas, zero dados fora do PC.

## Contexto (BD real, diagnóstico anonimizado)

4.299 → 2.433 sem categoria; TRF residual 2; restantes sobretudo
COMPRA 1.045, DÉBITO 501, PAG 110; 265 regras CONTAINS criadas em
lote. Cobertura em € continua distorcida por capital/transferências
grandes no denominador e o backtest por contagem esconde falsos
positivos em €. Lotes faziam 1 pedido/grupo e batiam no rate limit
próprio (HTTP 429); cartões sticky expandidos sobrepunham conteúdo.

## Auditoria ao repo (Regra Zero) — o que já existe, sem duplicar

- Grafo de correspondências + classes económicas + real vs. bruto
  com uma só fonte de efeito (ADR 002); `categorized_expense_pct`
  já é por € sobre despesa real, mas falta decomposição em 6 blocos
  visível, cobertura por movimentos E por €, por ano e por moeda.
- Backtest já é cronológico 70/30 (sem fuga temporal); falta
  walk-forward, métricas por € e estratificação banco/tipo/faixa/ano.
- OUTROS já decomposto e canais com sub-comerciante parcial
  (PAYPAL *X); falta extrator universal (Curve/Stripe/SumUp/Square/
  Klarna/Apple/Google/SEPA DD) e matcher de entidades semelhantes.
- Regras: match CONTAINS apenas; falta TOKEN_WORD e auditoria de
  colisões/genéricas com pausa/consolidação reversível.

## Decisão — fases (1 PR pequeno por fase, QA Gemini, autor≠auditor)

1. **Feito neste PR:** só barra compacta sticky (cartões expandidos
   em fluxo normal); backlog num único pedido transacional
   `POST /api/v1/automation/groups-bulk` (tudo ou nada, erro
   resumido, sem 429); revisão em lote de sugestões ML/grupo ≥70%
   com preview agrupado, desmarcação, confirmação explícita e
   Desfazer (servidor recalcula; cliente só exclui grupos; ≥500 €,
   bloqueados, ambíguos e TRF inseguro fora).
2. Métricas honestas: 6 blocos económicos mutuamente exclusivos
   (despesa real, rendimento real, transferências próprias, capital/
   património, reembolsos/terceiros, por confirmar), cobertura por
   movimentos e por €, por ano/total/moeda, reconciliação ao cêntimo.
3. Auditoria das regras CONTAINS + modo TOKEN_WORD; relatório
   dry-run antes de pausar/consolidar em massa (checkpoint David).
4. Canais/sub-comerciantes universais + entidades semelhantes
   (NFKD, formas societárias/cidades fora, token_sort + Jaccard/
   Jaro-Winkler com blocking; fusões só propostas ≥95%, com Undo;
   pessoas nunca viram categoria de despesa automática).
5. Walk-forward + calibração por valor/risco/moeda; precisão por
   contagem e por €, `false_positive_cents`, estratificação.
6. UI: saúde das regras, entidades semelhantes, backtest
   estratificado (100% Ui*, WCAG AA, PT-PT/EN).

## Alternativas rejeitadas

Expandir regras CONTAINS cegas; aceitar ML sem calibração por
valor/risco; embeddings/LLM ou addons nativos no core (consistência,
peso, Smart App Control); renomear categorias existentes.

## Consequências / segurança

Tudo local e reversível por lote; capital/TRF/canais nunca
auto-classificados como despesa; canais opacos sem texto do banco
ficam legitimamente em exceções por impacto €. Parar e perguntar
ao David: schema novo para CAPITAL, pausa em massa de regras,
qualquer dependência nova.

## Adenda — histórico por marca (só revisão)

A chave exata (até 3 palavras) não transferia aprendizagem entre lojas.
`organization/brandHistory.js` usa a primeira palavra da chave como marca,
apenas quando nada mais classificou o movimento. Confiança fixa 75: entra
no lote >=70 (confirmação explícita), abaixo do aplicar-todas (80) e da
auto-aplicação (>=90). No lote prevalece sobre o ML.

Risco residual: negócios não relacionados com o mesmo nome próprio e
categoria única no histórico (ver `brandHistoryBenchmark.test.js`).

## Adenda — pessoas e recorrentes variáveis

- Keywords e aliases `includes` casam só palavras inteiras; ganha a keyword
  mais longa e um empate entre pessoas não escolhe ninguém.
- Recorrente de valor variável: só débito direto de comerciante identificado,
  4+ cobranças mensais/trimestrais regulares, < 500 €, entre 0,5x e 2x o valor
  típico. Confiança fixa 0,7; nunca é criado sem confirmação.
