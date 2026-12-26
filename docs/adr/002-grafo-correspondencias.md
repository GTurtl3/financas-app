# ADR 002 — Grafo de correspondências e real vs. bruto

Data: 2026-12-26 · Estado: Aceite · Âmbito: categorização PR2

## Decisão

- `correspondenceGraphService` classifica tipos económicos
  determinísticos (interna/topup, reembolso, pass-through, salário,
  comerciante, taxa bancária, ATM) sem adivinhar movimentos opacos
  (`TRF MBWAY` sem contraparte fica por rever).
- Candidatos a link são puros (não escrevem na BD): interno/topup
  entre contas ±5d com pista textual, pass-through mesma chave ±10d,
  reembolso mesma chave ≤14d. Aplicação automática é o PR3.
- Débitos diretos anónimos (sem credor) agrupam por cadência
  25–35d/350–380d e valor ±5% numa série nomeável numa decisão.
- `economic_breakdown` no overview: real = bruto − links
  confirmados/auto, teto `ABS(amount)` por movimento. Uma só fonte
  de efeito: `TRANSFER`/`REFUND`/`DEBT_SETTLEMENT` nunca deduzem
  outra vez via link.

## Consequências

- Totais existentes não mudam; o breakdown é aditivo e reconcilia
  ao cêntimo com o bruto.
- Sem schema novo, sem dependências novas.
