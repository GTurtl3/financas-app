# Motor de correspondências — PR1 (migração v3, normalizador e aliases)

Base para automatizar correspondências financeiras sem o utilizador
categorizar tudo à mão. Este PR só cria a fundação; o grafo de
correspondências e as métricas real vs. bruto são o PR2.

## Migração v3

- Aditiva e transacional, com snapshot verificado `.pre-v3.bak` antes de
  migrar uma base de dados existente e rollback total em caso de falha.
- Não duplica o que já existia: `normalized_key`, `payment_method` e
  `confidence` vêm da v1. O novo é `detected_kind`,
  `classification_reason` e `auto_run_id` em `transactions`;
  `default_category_id` e `entity_role` em `people`; origem, pausa e
  contadores em `categorization_rules`; e as tabelas `automation_runs`,
  `entity_aliases`, `transaction_links` e `classification_feedback`.
- Invariantes verificados dentro da migração: `COUNT` e `SUM(amount)`
  por conta iguais antes/depois e `PRAGMA integrity_check` ok.
- `confidence` persistido é sempre inteiro **0–100**. Valores legados em
  fração 0..1 são normalizados na fronteira (0,95 → 95) e escritas
  futuras fora da escala são corrigidas.
- Backfill: pares `linked_transaction_id` passam a `transaction_links`
  (`INTERNAL_TRANSFER`, deduplicados nos dois sentidos). Órfãos e pares
  assimétricos são reportados em `audit_log`
  (`migration_v3_backfill`), sem apagar dados. `people.match_keywords`
  passa a `entity_aliases`; padrões genéricos (ex.: `COMPRA`) ou
  ambíguos (dois donos) são rejeitados e reportados, nunca adivinhados.

## Regra de efeito único (contrato para o PR2)

Uma só fonte de efeito por movimento: `transaction_links` regista a
correspondência, mas a dedução nos totais pertence a uma única camada.
Nunca deduzir duas vezes pelo mesmo movimento (ex.: link de reembolso
mais `REFUND`/dívidas). Invariante imposto na base de dados:
`SUM(allocated_cents) <= ABS(amount)` da origem, por movimento de
origem e excluindo links rejeitados.

## Normalizador e aliases

- `canonicalDescription()` devolve chave normalizada, meio de pagamento
  (domínio existente em minúsculas, incluindo `topup` para
  Revolut/Moey/Curve/Wise), tipo de descrição e IBAN PT quando presente.
- `entityAliasService`: adicionar alias valida genérico/ambíguo;
  resolver descrição só devolve entidade quando há um único dono.
