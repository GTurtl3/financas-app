# Architecture Decision Records (ADR)

Decisões estruturais registadas em ficheiros curtos:
contexto, decisão, alternativas rejeitadas, consequências e
impacto de segurança/privacidade.

## Índice

- [ADR — Sync E2EE pausado](../adr-sync-e2ee.md) /
  [PT](../adr-sync-e2ee.pt.md): desktop/mobile como thin clients,
  telemóvel via Tailscale Serve/PWA; sync PC↔PC fica para fase 1
  futura, base local mobile só em v2.0.

- [ADR 001 — Taxonomia e léxico semântico de categorização](001-taxonomia-categorizacao.md):
  nomes existentes intactos, 14 categorias só no seed novo, chaves
  semânticas fail-closed, prefixos genéricos sem sugestões.

- [ADR 002 — Grafo de correspondências](002-grafo-correspondencias.md):
  classes económicas, séries anónimas DD e real vs. bruto com uma
  só fonte de efeito por movimento.
- [ADR 003 — Motor calibrado + ML local](003-motor-calibrado-ml-local.md):
  Laplace, Naive Bayes local (teto 84), matriz risco/valor, circuit
  breaker, backtest e auto-pause.
- [ADR 004 — UI só exceções](004-ui-so-excecoes.md):
  painel no Organizar com decisão única por grupo, real vs. bruto
  e backtest; opacos nunca decididos às cegas.
- [ADR 005 — Majors frontend](005-frontend-majors-tailwind4-vite8.md):
  Tailwind 4 CSS-first, Vite 8/Rolldown, vue-router 5, lucide 1.0
  (migração dedicada do Dependabot #117, sem bump cego).

- [ADR 006 — Modularização por domínio](006-modularizacao-por-dominio.md):
  dividir por responsabilidade (alvo 80–250 linhas), 1 PR = 1
  extração sem mudar comportamento; fila de ficheiros >450.

- [ADR 007 — Arquitetura universal de categorização](007-arquitetura-universal-categorizacao.md):
  plano Gemini auditado ao repo, fases sem duplicar o existente;
  lote transacional sem 429, métricas 6 blocos, regras TOKEN_WORD,
  canais/sub-comerciantes, entidades semelhantes, walk-forward.

- [ADR 008 — Estrutura simples](008-estrutura-simples.md):
  core menos mas melhor, navegação de 4 itens, Início no último
  mês com dados, resto em Avançado sem apagar rotas/dados.

- [ADR 009 — Linguagem e fronteiras](009-linguagem-e-fronteiras.md):
  sem rewrite; TS incremental no frontend, JS+JSDoc no backend,
  OpenAPI com schemas, backend como núcleo confiável.

## Como adicionar

1. Criar `docs/adr/NNN-titulo-curto.md` (numeração sequencial).
2. Incluir data, estado (Proposto/Aceite/Substituído), âmbito,
   contexto, decisão, alternativas rejeitadas, consequências e
   impacto de segurança/privacidade.
3. Adicionar a ligação neste índice no mesmo PR.
