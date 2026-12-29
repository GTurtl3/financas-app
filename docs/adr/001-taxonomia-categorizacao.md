# ADR 001 — Taxonomia e léxico semântico de categorização

Data: 2026-12-26 · Estado: Aceite · Âmbito: categorização automática

## Contexto

Com 4.276 movimentos sem categoria, as sugestões agrupavam por prefixo
bancário genérico (`BITO DIRETO` — bug de acentos em `DÉBITO DIRETO` —,
`COMPRA ESTRANG`, `TRF MBWAY`, `COB REC`), gerando falsos positivos em
massa. O léxico PT devolvia nomes literais de categorias, acoplado ao
seed antigo.

## Decisão

- BDs existentes: nomes de categorias intactos. Zero renomeação ou fusão
  automática em migrações; histórico, orçamentos e regras preservados.
- Instalações novas (`seed.sql`): taxonomia limpa de 18 categorias
  planas PT-PT + tags transversais. Transferências próprias,
  pass-through e duplicados são tipos económicos, nunca categorias.
- Categorias reais BOTH pedidas pelo utilizador (2026-12-27):
  Transferências entre Pessoas, Reembolsos e Partilhas, Poupança e
  Investimento, Crédito e Dívidas. Entram uma vez em BDs existentes
  (`ensureRealCategories`, marcador próprio, sem renomear nada);
  apagadas depois, não ressuscitam. TRF/MB Way entre pessoas sugere
  Transferências entre Pessoas, nunca Impostos/comerciante por
  histórico — só regra explícita do utilizador vence.
- Léxico PT devolve chaves semânticas (`GROCERIES`, `HOUSING`,
  `TELECOM`, `BANK_FEES`, `CASH_ATM`, `SALARY`, …), resolvidas em
  runtime para o `category_id` existente por mapa de nomes conhecidos
  (ex.: `HOUSING` casa com `Casa & Serviços` e `Casa e Serviços`).
- Fail-closed: sem correspondência inequívoca devolve `null` e o
  movimento vai para exceções. Nunca cria categorias automaticamente.
- Confiança do léxico: monopropósito teto 92, multipropósito teto 75
  (só sugere, nunca aplica direto). Match por fronteira de palavra.
- Prefixos genéricos estão proibidos de gerar sugestão, alias ou regra;
  normalização NFD partilhada (`merchant.js`).

## Alternativas rejeitadas

Renomear categorias existentes por migração (surpresas em upgrades);
léxico a devolver nomes fixos (parte com nomes personalizados);
criar categoria em falta automaticamente (polui a BD do utilizador).

## Consequências e segurança

Quem quiser alinhar uma BD antiga com os 14 nomes renomeia/funde na UI,
mantendo IDs e ligações. Sem rede, sem dependências novas, sem schema
novo; dados continuam locais.


## Adenda 2026-12-29 — categorias recomendadas verificáveis

David autorizou inventar/recomendar categorias em falta, sem ativar sem
verificação. O preview pode propor nome PT/EN, motivo e impacto a partir
de grupos/entidades/recorrentes e mostrar categorias semelhantes. Só
`confirm: true` em sessão reautenticada cria a categoria (ou usa uma
semelhante escolhida) e, se pedido, aplica o lote recalculado no
servidor; rejeitar é persistente e desfazer repõe movimentos e remove a
categoria criada se ainda não tiver outras ligações. Automação continua
fail-closed: recomendação nunca é ativação.
