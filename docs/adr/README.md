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

## Como adicionar

1. Criar `docs/adr/NNN-titulo-curto.md` (numeração sequencial).
2. Incluir data, estado (Proposto/Aceite/Substituído), âmbito,
   contexto, decisão, alternativas rejeitadas, consequências e
   impacto de segurança/privacidade.
3. Adicionar a ligação neste índice no mesmo PR.
