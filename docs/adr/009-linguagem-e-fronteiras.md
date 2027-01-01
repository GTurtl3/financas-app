# ADR 009 — Linguagem e fronteiras frontend/backend

- Data: 2027-01-01
- Estado: Aceite (execução faseada, sem rewrite)
- Âmbito: TypeScript incremental vs. JavaScript; placement

## Contexto

Medido no repo: 319 ficheiros JS (~40 mil linhas), 99 SFC Vue
(~13,4 mil), zero TypeScript/tsconfig/JSDoc. Backend já está em
camadas (rotas → controllers → services → repositories) e o
frontend em views/composables/services/design system. O risco
não é a sintaxe: são fronteiras sem contrato (198 rotas, OpenAPI
quase sem schemas, linhas SQLite sem forma declarada).

## Decisão

1. **Sem rewrite nem rename em massa.** Feature freeze mantém-se.
2. **Frontend primeiro, incremental:** quando David aprovar as
   devDependencies exatas (`typescript` + `vue-tsc`, só dev),
   converter services/utils e depois SFCs por pasta (≤10/PR),
   `allowJs` ligado, typecheck fora do build até provar valor.
   O `dist/` não muda: Tauri/Capacitor/Docker/portable intactos.
3. **Backend fica JS + JSDoc/`checkJs` opt-in por ficheiro**
   (utils → repositories → fronteiras de services). TypeScript
   no backend só após spike medido (Node 24 type-stripping vs.
   `tsc` emit) com smoke nativo Windows/Linux/macOS + Docker,
   porque packaging allowlist, worker, launchers e SQL assets
   são onde renames partem.
4. **OpenAPI com schemas** por grupo de endpoints, em paralelo:
   é o contrato que torna tipos DTO fiáveis em vez de afirmados.
5. **Fronteira de confiança:** backend é o núcleo confiável
   (auth/PIN/cofre, matemática em cêntimos, SQLite, parsing,
   automação determinística, backup); frontend é apresentação
   (layout, i18n Intl, acessibilidade, estado transitório), sem
   segredos nem totais calculados sobre listas cruas. Política
   de automação impõe-se no servidor, nunca por flag do cliente.

## Alternativas rejeitadas

- Rewrite/big-bang TS: reintroduz bugs em auth/cofre/backup/
  import sem valor visível, durante freeze e NO-GO de release.
- Pacote partilhado de tipos já: muda contextos Docker/packaging;
  duplicar DTOs pequenos ou gerar do OpenAPI quando houver schemas.
- JSDoc em tudo de uma vez: anotação em massa sem gate mede mal;
  ratchet por ficheiro com contagem de verificados por PR.

## Consequências e segurança

- Gates por fase: typecheck 0 erros, `any`/supressões a descer
  (grep em CI), testes+build verdes, bundle ±1%, zero deps de
  runtime novas. Qualquer fase que exija dependência runtime,
  pacote partilhado ou relaxar packaging-guard volta a David.
- Tipos não substituem validação runtime server-side nem
  autorização anti-IDOR; complementam-na.

## Fase 1 executada (2027-01-01)

David aprovou as devDependencies. Versões exatas: `typescript`
6.0.3 + `vue-tsc` 3.4.5 — não 7.1.2 (latest), porque o vue-tsc
3.4.5 não arranca sobre o TypeScript 7 (API antiga removida; o
content-mapper Vue ainda é alpha). `tsconfig` strict mínimo,
`allowJs`, `checkJs` desligado, script `typecheck` fora do build.
Convertidos só `utils/queryState` e `utils/asyncTab` (fronteira
pura, sem importadores backend). Próximas fases ≤10 ficheiros/PR.
