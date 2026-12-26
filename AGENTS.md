# AGENTS.md — financas-app

Guia para agentes de IA e contribuidores. Detalhe em `README.md`,
`CONTRIBUTING.md`, `SECURITY.md` e `docs/`.

## Invariantes

- Dados financeiros são locais: GitHub guarda só código, nunca bases de
  dados, extratos, segredos ou dados pessoais.
- API-first: toda a funcionalidade via `/api/v1` + OpenAPI; a UI consome
  a mesma API, sem atalhos privados.
- Mobile-first, design system reutilizável, PT-PT + EN.
- Segurança OWASP: autorização server-side em cada recurso (anti-IDOR),
  validação server-side, segredos só em backend/env, nunca confiar em
  valores/roles do cliente.
- Montantes em cêntimos/inteiros, nunca float; reconciliar contagens.
- Caminhos derivados/adaptáveis, nunca fixos por SO.
- Zero addons nativos novos sem aprovação explícita do David
  (anti-slopsquatting: confirmar existência/autor/adoção de pacotes).
- Quem escreve nunca aprova o próprio trabalho; PRs pequenos, um
  objetivo, branch isolada, limite de 3 tentativas por erro idêntico.
- Tokens de API scoped read/write/admin; admin nunca para agentes.
- Apagar a base de dados exige PIN no mesmo pedido.

## Verificação (antes de concluir)

- Backend: `npm ci && npm test` em `backend/`.
- Frontend: `npm ci && npm test && npm run build` em `frontend/`.
- Volume realista, reconciliação entre ecrãs, período/definição em
  cada número.
- CI verde obrigatório antes de merge; workflows em `packaging/`
  são copiados para `.github/workflows/` pelo David.
- Documentação e ADRs (`docs/adr/`) atualizados no mesmo PR.

## Fora de âmbito sem aprovação

- Releases/tags, workflows ativos, base de dados real do David.
- Sync E2EE está pausado (ver `docs/adr-sync-e2ee.md`).
