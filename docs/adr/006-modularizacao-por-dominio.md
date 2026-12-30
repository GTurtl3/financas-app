# ADR 006 — Modularização por domínio (sem fragmentação)

- Data: 2026-12-27
- Estado: Aceite
- Âmbito: organização de código em todos os projetos do David
  (regras completas no kit standards 2026,
  `docs/standards/modularizacao-codigo-2026.md`)

## Contexto

Auditoria à main `d3372dc`: 263 ficheiros em `backend/src` +
`frontend/src`; 18 ficheiros de código >450 linhas e 9 entre
300–450 (i18n excluído da leitura: dicionários são exceção).
Maior: `backend/src/services/organizationService.js` (1117),
seguido de `importService.js` (848) e `TransactionsView.vue` (665).
A estrutura já é por camadas com módulos (`backend/src/modules`,
`frontend/src/modules`, design system `components/ui`), sem
`fetch` direto em componentes Vue nem SQL em rotas; os problemas
são ficheiros grandes com várias razões de mudança, não fronteiras
partidas. `process.env` aparece em 5 ficheiros backend (alvo:
só config). Clone local é shallow, por isso churn/co-change de
90 dias não foi medido — não inventar esses números.

## Decisão

- Dividir por domínio/responsabilidade, não ao máximo: alvo
  80–250 linhas/ficheiro, alerta 300, vermelho 450 (exceções:
  gerados, migrações, i18n, fixtures). Extrair só com razão de
  mudança distinta ou reutilização real (regra de três).
- 1 PR = 1 extração/fronteira, zero mudança de comportamento,
  testes de caracterização existentes antes/depois.
- Primeiro passo: deteção de duplicados/recorrentes sai de
  `organizationService.js` (1117→981) para
  `services/organization/detection.js` (142), funções puras
  sobre movimentos carregados, mesma API pública do serviço.
- Feito a seguir: triagem/automação segura do mesmo serviço
  (981→837) para `services/organization/triage.js`, dependências
  injetadas para não criar ciclo de imports.
- Feito a seguir: perfis + pré-visualização de extratos
  (parsing, só leitura) saem de `importService.js` (848→698) para
  `services/import/preview.js` (185), dependências injetadas para
  não criar ciclo de imports, mesma API pública do serviço.
- Feito a seguir: quarentena inteligente + sugestões de regras
  saem de `importService.js` (698→510) para
  `services/import/quarantine.js` (222), dependências injetadas,
  mesma API pública do serviço.
- Feito a seguir: `process.env` centralizado em
  `backend/src/config/env.js` (leitura preguiçosa, testes mudam
  o ambiente em runtime); `backend/src` + `server.js` já não lêem
  o ambiente diretamente. Scripts de entrada ficam à parte.
- Feito a seguir: ações em lote de `TransactionsView.vue`
  (665→592) para `composables/useTransactionBulkActions.js`
  (107), dependências injetadas, comportamento inalterado.
- Feito a seguir: upload múltiplo/lote sai de
  `importService.js` (510→438) para `services/import/batch.js`
  (95), dependências injetadas, mesma API pública do serviço.
- Feito a seguir: lógica de upload/pré-visualização sai de
  `StatementUploadCard.vue` (616→294) para
  `composables/useStatementUpload.js` (354), componente fica
  só com template, comportamento inalterado.
- Feito a seguir: formulários CRUD do planeamento saem de
  `PlanningView.vue` (551→267) para
  `composables/usePlanningForms.js` (316), dependências
  injetadas, comportamento inalterado.
- Feito a seguir: sessões/emparelhamento/PIN saem de
  `SystemBackupPanel.vue` (524→420) para
  `composables/useSystemAuth.js` (127), dependências injetadas,
  comportamento inalterado.
- Feito a seguir: seleção/aplicação de sugestões sai de
  `OrganizationSuggestions.vue` (515→413) para
  `composables/useSuggestionSelection.js` (123), dependências
  injetadas, comportamento inalterado.
- Feito a seguir: ações de dívidas/acertos saem de
  `PeopleDebtsView.vue` (472→413) para
  `composables/usePeopleDebtActions.js` (85), dependências
  injetadas, comportamento inalterado.
- Feito a seguir: fila 1 (classificar com preview) sai de
  `TriageQueues.vue` (467→398) para
  `composables/useTriageClassify.js` (89), dependências
  injetadas, comportamento inalterado.
- Feito a seguir: modais de movimentos saem de
  `TransactionsView.vue` (592→527) para
  `composables/useTransactionModals.js` (92), dependências
  injetadas, comportamento inalterado.
- Feito a seguir: ações rápidas/auto-organização saem de
  `TransactionsView.vue` (527→416) para
  `composables/useTransactionQuickActions.js` (141),
  dependências injetadas, comportamento inalterado.
- Fila Vue >450 concluída: maior Vue é
  `SystemBackupPanel` 420. Restantes ficheiros >450 são
  backend.
- Feito a seguir: motor de sugestões sai de
  `organizationService.js` (837→582) para
  `services/organization/suggestions.js` (260), mesma API
  pública do serviço, comportamento inalterado.
- Feito a seguir: revisão de duplicados/recorrentes sai de
  `organizationService.js` (582→394) para
  `services/organization/review.js` (197), mesma API pública;
  o serviço fica abaixo de 450 linhas. Restantes backend
  >450: `transactionService.js`, `localAuth.js`,
  `vaultService.js`, `cleanupService.js`,
  `transactionRepository.js`, `personService.js`,
  `database.js`.

- Feito a seguir: pares de transferência interna
  (preview/auto-link/undo) saem de `transactionService.js`
  (642→464) para `services/transaction/transfers.js` (192),
  mesma API pública, comportamento inalterado.
- Feito a seguir: relatório de limpeza só-leitura (deteção de
  duplicados/sobreposições) sai de `cleanupService.js`
  (557→370) para `services/cleanup/report.js` (195), mesma API
  pública; as ações de limpeza importam os detetores do novo
  módulo. O serviço fica abaixo de 450 linhas.
- Feito a seguir: apagar perfil com snapshot em auditoria e
  desfazer sai de `personService.js` (521→434) para
  `services/person/deletion.js` (96), mesma API pública,
  comportamento inalterado. O serviço fica abaixo de
  450 linhas.
- Feito a seguir: listagem de movimentos (filtros/ordenação)
  e leitura por id saem de `transactionRepository.js`
  (536→388) para `repositories/transaction/queries.js` (156),
  mesma API pública, comportamento inalterado; o repositório
  importa `findById` do novo módulo para uso interno, sem
  ciclo. O repositório fica abaixo de 450 linhas.
- Feito a seguir: validação de payloads de movimento
  (criar/atualizar, relações, ligação manual) sai de
  `transactionService.js` (464→337) para
  `services/transaction/validation.js` (152), mesma API
  pública, comportamento inalterado; o serviço importa
  `TRANSACTION_TYPES`, `assertRelationsExist`,
  `parseOptionalId` e os validadores do novo módulo, sem
  ciclo. O serviço fica abaixo de 450 linhas.
- Feito a seguir: helpers legados de colunas/seed `ensure*`
  (mais `tableExists`/`seedAlreadyDone`, só usados por eles e
  por `applySchemaAndSeed`) saem de `database.js` (491→344)
  para `db/ensureColumns.js` (163), verbatim, mesma API
  pública, mesmo SQL/condições/ordem de chamadas;
  `ensureColumns.js` não importa nada, sem ciclo. A base de
  dados fica abaixo de 450 linhas.

- Red-zone (rascunho para revisão do David, sem merge
  automático): helpers cripto de PIN/segredo da instância/
  bootstrap saem de `auth/localAuth.js` (602→552) para
  `auth/cryptoHelpers.js` (72), verbatim, API pública
  re-exportada igual, sem ciclo. A closure de sessões
  (~520 linhas) fica intacta de propósito: extraí-la é
  risco auth e exige revisão dedicada; o ficheiro continua
  acima de 450 até essa decisão.

- Red-zone (rascunho para revisão do David, sem merge
  automático): caminhos do Cofre e helpers de IO atómico
  (tmp+fsync+rename, geração .prev) saem de
  `services/vaultService.js` (585→527) para
  `services/vault/io.js` (72), verbatim, API pública igual,
  sem ciclo (`io.js` só importa `db/database.js` e
  `utils/permissions.js`). O estado desbloqueado/DEK em
  memória fica intacto de propósito; o ficheiro continua
  acima de 450 até revisão dedicada dessa parte.
- Carregamento a pedido (2026-12-30): os separadores de
  `MaintenanceView.vue` entram via `utils/asyncTab.js` e o
  Chart.js regista-se só em `utils/chartSetup.js`; um tipo de
  gráfico, escala ou plugin novo é acrescentado aí.

## Alternativas rejeitadas

- Reescrever para `modules/<domínio>/` em todo o backend de uma
  vez: diff gigante, risco sem ganho imediato; a fronteira atual
  services/repositories/routes já separa camadas.
- Fragmentar em ficheiros triviais: cria saltos e co-change.

## Consequências

- Refactors pequenos e reversíveis; cada PR prova comportamento
  igual com a suite existente.
- Ficheiros >450 continuam a existir até à sua vez na fila;
  nenhum ficheiro novo deve nascer >300 sem justificação.
