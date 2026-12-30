// Contrato OpenAPI 3.1 da API v1 (modular: tabela de rotas + construtor).
// Cobertura total das rotas montadas — o teste pr5 compara esta tabela com
// os routers reais (registry + auth/vault/security) e com os âmbitos de
// auth/apiTokens.js. Valores monetários em cêntimos inteiros salvo indicação.
// Âmbitos: read = só agregados GET; write = ler/registar sem DELETE nem
// áreas sensíveis; admin = tudo o resto (NUNCA para agentes); session =
// sessão do dispositivo (cookie/X-Session-Token), muitas vezes reautenticada
// (step-up) — token de máquina sozinho não chega.
import { API_VERSION } from '../modules/registry.js';

// [método, caminho, tag, resumo]
const ROUTES = [
  ['get', '/accounts', 'Contas', 'Listar contas com saldo'],
  ['get', '/accounts/{id}', 'Contas', 'Obter conta'],
  ['post', '/accounts', 'Contas', 'Criar conta'],
  ['put', '/accounts/{id}', 'Contas', 'Atualizar conta'],
  ['delete', '/accounts/{id}', 'Contas', 'Apagar conta (sessão reautenticada)'],
  ['get', '/accounts/{id}/checkpoints', 'Contas', 'Checkpoints de saldo com divergência por intervalo (cêntimos)'],
  ['post', '/accounts/{id}/checkpoints', 'Contas', 'Criar checkpoint de saldo manual'],
  ['get', '/transactions', 'Movimentos', 'Listar movimentos (filtros/paginação)'],
  ['get', '/transactions/{id}', 'Movimentos', 'Obter movimento'],
  ['post', '/transactions', 'Movimentos', 'Registar movimento'],
  ['put', '/transactions/{id}', 'Movimentos', 'Atualizar movimento (manual = is_locked)'],
  ['delete', '/transactions/{id}', 'Movimentos', 'Apagar movimento'],
  ['post', '/transactions/transfer', 'Movimentos', 'Registar transferência interna (par ligado)'],
  ['post', '/transactions/link', 'Movimentos', 'Ligar par de transferência interna'],
  ['get', '/transactions/internal-transfer-pairs', 'Movimentos', 'Pares prováveis de transferência interna'],
  ['post', '/transactions/auto-link-transfers', 'Movimentos', 'Ligar pares internos em lote (sessão reautenticada)'],
  ['post', '/transactions/auto-link-undo', 'Movimentos', 'Desfazer lote auto-link (409 UNDO_CONFLICT; force opcional)'],
  ['get', '/transactions/uncategorized-groups', 'Movimentos', 'Grupos sem categoria'],
  ['patch', '/transactions/bulk', 'Movimentos', 'Editar movimentos em lote (sessão reautenticada)'],
  ['post', '/transactions/bulk-delete', 'Movimentos', 'Apagar movimentos em lote (sessão reautenticada)'],
  ['post', '/transactions/bulk-undo', 'Movimentos', 'Desfazer lote (409 UNDO_CONFLICT; force opcional)'],
  ['get', '/categories', 'Categorias', 'Listar categorias'],
  ['post', '/categories', 'Categorias', 'Criar categoria'],
  ['put', '/categories/{id}', 'Categorias', 'Atualizar categoria'],
  ['delete', '/categories/{id}', 'Categorias', 'Apagar categoria (sessão reautenticada)'],
  ['get', '/tags', 'Tags', 'Listar tags'],
  ['post', '/tags', 'Tags', 'Criar tag'],
  ['put', '/tags/{id}', 'Tags', 'Atualizar tag'],
  ['delete', '/tags/{id}', 'Tags', 'Apagar tag (sessão reautenticada)'],
  ['get', '/rules', 'Regras', 'Listar regras de categorização'],
  ['post', '/rules', 'Regras', 'Criar regra'],
  ['put', '/rules/{id}', 'Regras', 'Atualizar regra'],
  ['delete', '/rules/{id}', 'Regras', 'Apagar regra'],
  ['post', '/rules/apply', 'Regras', 'Aplicar regras retroativamente (sessão reautenticada)'],
  ['get', '/people', 'Pessoas', 'Listar pessoas/entidades com saldo'],
  ['get', '/people/{id}', 'Pessoas', 'Obter pessoa'],
  ['post', '/people', 'Pessoas', 'Criar pessoa'],
  ['put', '/people/{id}', 'Pessoas', 'Atualizar pessoa'],
  ['delete', '/people/{id}', 'Pessoas', 'Apagar pessoa (sessão reautenticada)'],
  ['get', '/people/discover', 'Pessoas', 'Descobrir candidatos a pessoa'],
  ['get', '/people/cleanup-preview', 'Pessoas', 'Pré-visualizar limpeza de perfis lixo/canais/variantes'],
  ['post', '/people/cleanup', 'Pessoas', 'Limpar perfis lixo confirmados (sessão reautenticada, reversível)'],
  ['post', '/people/cleanup-undo', 'Pessoas', 'Desfazer limpeza de perfis (sessão reautenticada)'],
  ['post', '/people/bulk', 'Pessoas', 'Criar pessoas em lote (sessão reautenticada)'],
  ['post', '/people/bulk-undo', 'Pessoas', 'Desfazer lote de pessoas (409 UNDO_CONFLICT; force opcional)'],
  ['post', '/people/delete-undo', 'Pessoas', 'Desfazer apagar pessoa (409 UNDO_CONFLICT; force opcional)'],
  ['get', '/people/{id}/suggestions', 'Pessoas', 'Sugestões para a pessoa'],
  ['get', '/people/{id}/linkable-transactions', 'Pessoas', 'Movimentos ligáveis à pessoa'],
  ['post', '/people/{id}/link-transactions', 'Pessoas', 'Ligar movimentos à pessoa (sessão reautenticada)'],
  ['get', '/debts', 'Dívidas', 'Listar dívidas'],
  ['post', '/debts', 'Dívidas', 'Registar dívida avulsa'],
  ['post', '/debts/split', 'Dívidas', 'Dividir movimento em dívidas'],
  ['put', '/debts/{id}', 'Dívidas', 'Atualizar dívida'],
  ['delete', '/debts/{id}', 'Dívidas', 'Apagar dívida'],
  ['post', '/debts/settlements', 'Dívidas', 'Registar acerto'],
  ['post', '/debts/settlements/bulk', 'Dívidas', 'Acertos em lote (sessão reautenticada)'],
  ['delete', '/debts/settlements/{id}', 'Dívidas', 'Apagar acerto'],
  ['get', '/stats/dashboard', 'Estatísticas', 'Agregado dashboard do mês (read)'],
  ['get', '/stats/overview', 'Estatísticas', 'Agregado overview com auditoria/reconciliação (read)'],
  ['get', '/stats/periods', 'Estatísticas', 'Agregados por período (read)'],
  ['get', '/insights', 'Insights', 'Insights agregados (read)'],
  ['get', '/insights/annual', 'Insights', 'Insights anuais (read)'],
  ['get', '/insights/annual.csv', 'Insights', 'Export CSV anual não encriptado (sessão reautenticada/PIN; nunca read/write/admin)'],
  ['get', '/reports/monthly', 'Relatórios', 'Relatório mensal agregado (read)'],
  ['get', '/reports/annual', 'Relatórios', 'Relatório anual agregado (read)'],
  ['get', '/reports/irs', 'Relatórios', 'Resumo IRS agregado (read)'],
  ['get', '/reports/subscriptions-cost', 'Relatórios', 'Custo anual de subscrições (read)'],
  ['post', '/reports/simulators/compound', 'Relatórios', 'Simulador de juro composto'],
  ['get', '/reports/export.csv', 'Relatórios', 'Export CSV não encriptado (sessão reautenticada/PIN; nunca read/write/admin)'],
  ['get', '/planning/recurring', 'Planeamento', 'Listar recorrentes'],
  ['post', '/planning/recurring', 'Planeamento', 'Criar recorrente'],
  ['put', '/planning/recurring/{id}', 'Planeamento', 'Atualizar recorrente'],
  ['delete', '/planning/recurring/{id}', 'Planeamento', 'Apagar recorrente'],
  ['post', '/planning/recurring/{id}/generate-bill', 'Planeamento', 'Gerar conta a pagar do recorrente'],
  ['get', '/planning/bills', 'Planeamento', 'Listar contas a pagar'],
  ['post', '/planning/bills', 'Planeamento', 'Criar conta a pagar'],
  ['put', '/planning/bills/{id}', 'Planeamento', 'Atualizar conta a pagar'],
  ['delete', '/planning/bills/{id}', 'Planeamento', 'Apagar conta a pagar'],
  ['get', '/planning/forecast', 'Planeamento', 'Previsão de fluxo'],
  ['get', '/planning/reconcile/suggestions', 'Planeamento', 'Sugestões de reconciliação'],
  ['post', '/planning/reconcile/confirm', 'Planeamento', 'Confirmar reconciliação'],
  ['get', '/budgets', 'Orçamentos', 'Listar orçamentos'],
  ['get', '/budgets/status', 'Orçamentos', 'Estado dos orçamentos no mês'],
  ['post', '/budgets', 'Orçamentos', 'Criar orçamento'],
  ['put', '/budgets/{id}', 'Orçamentos', 'Atualizar orçamento'],
  ['delete', '/budgets/{id}', 'Orçamentos', 'Apagar orçamento'],
  ['get', '/net-worth/summary', 'Património', 'Património líquido (read)'],
  ['get', '/net-worth/items', 'Património', 'Listar itens de património'],
  ['post', '/net-worth/items', 'Património', 'Criar item'],
  ['put', '/net-worth/items/{id}', 'Património', 'Atualizar item'],
  ['delete', '/net-worth/items/{id}', 'Património', 'Apagar item'],
  ['get', '/net-worth/snapshots', 'Património', 'Snapshots de património (read)'],
  ['post', '/net-worth/snapshots', 'Património', 'Criar snapshot'],
  ['get', '/goals', 'Objetivos', 'Listar objetivos'],
  ['post', '/goals', 'Objetivos', 'Criar objetivo'],
  ['put', '/goals/{id}', 'Objetivos', 'Atualizar objetivo'],
  ['delete', '/goals/{id}', 'Objetivos', 'Apagar objetivo (sessão reautenticada)'],
  ['post', '/goals/{id}/contributions', 'Objetivos', 'Adicionar contribuição'],
  ['delete', '/goals/contributions/{id}', 'Objetivos', 'Apagar contribuição'],
  ['get', '/investments', 'Investimentos', 'Listar posições'],
  ['post', '/investments', 'Investimentos', 'Criar posição'],
  ['put', '/investments/{id}', 'Investimentos', 'Atualizar posição'],
  ['delete', '/investments/{id}', 'Investimentos', 'Apagar posição (sessão reautenticada)'],
  ['post', '/investments/{id}/dividends', 'Investimentos', 'Registar dividendo'],
  ['post', '/investments/import-prices', 'Investimentos', 'Importar preços (CSV no corpo)'],
  ['get', '/loans', 'Empréstimos', 'Listar empréstimos'],
  ['post', '/loans', 'Empréstimos', 'Criar empréstimo'],
  ['put', '/loans/{id}', 'Empréstimos', 'Atualizar empréstimo'],
  ['delete', '/loans/{id}', 'Empréstimos', 'Apagar empréstimo (sessão reautenticada)'],
  ['post', '/loans/{id}/payments', 'Empréstimos', 'Registar pagamento'],
  ['get', '/automation/suggestions', 'Automação', 'Sugestões de organização'],
  ['get', '/automation/triage', 'Automação', 'Triagem em 4 filas com contadores honestos'],
  ['post', '/automation/triage/classify-preview', 'Automação', 'Pré-visualizar classificação de grupo (não altera nada)'],
  ['post', '/automation/triage/classify-group', 'Automação', 'Classificar grupo inteiro (sessão reautenticada; 409 se expected_count divergir)'],
  ['post', '/automation/auto-organize', 'Automação', 'Auto-organizar (sessão reautenticada)'],
  ['post', '/automation/run-safe', 'Automação', 'Automatização segura >=95% sem ambiguidade, valores grandes manuais; learn opt-in, resumo de exceções e batch_id para Desfazer (sessão reautenticada)'],
  ['post', '/automation/run', 'Automação', 'Motor calibrado risco/valor + ML local; circuit breaker NEEDS_CONFIRMATION >200 ou >10000 EUR (sessão reautenticada)'],
  ['get', '/automation/exceptions', 'Automação', 'Fila de exceções por grupo ordenada por impacto EUR (cursor)'],
  ['post', '/automation/batch-review', 'Automação', 'Revisão em lote de sugestões ML/grupo >=70%: preview agrupado sem confirm, aplicação só com confirm=true e Desfazer (sessão reautenticada)'],
  ['post', '/automation/groups-bulk', 'Automação', 'Backlog em lote num só pedido transacional (tudo ou nada, erro resumido; sessão reautenticada)'],
  ['post', '/automation/group-decision', 'Automação', 'Decisão única por grupo com aprendizagem (sessão reautenticada)'],
  ['get', '/automation/backtest', 'Automação', 'Backtest local precisão/recall/coverage; cold start devolve dry-run'],
  ['get', '/automation/metrics', 'Automação', 'Métricas de automação (% categorizado, regras pausadas, última execução)'],
  ['post', '/automation/runs/{id}/undo', 'Automação', 'Desfazer execução calibrada (409 se editado depois)'],
  ['post', '/automation/apply', 'Automação', 'Aplicar sugestões (sessão reautenticada)'],
  ['post', '/automation/undo/{batchId}', 'Automação', 'Desfazer lote de organização (409 UNDO_CONFLICT; force opcional)'],
  ['post', '/automation/duplicates/dismiss', 'Automação', 'Ignorar duplicados prováveis'],
  ['post', '/automation/duplicates/resolve', 'Automação', 'Resolver duplicados (sessão reautenticada)'],
  ['post', '/automation/duplicates/exact-resolve', 'Automação', 'Resolver duplicados exatos (sessão reautenticada)'],
  ['post', '/automation/duplicates/undo/{batchId}', 'Automação', 'Desfazer resolução de duplicados (sessão reautenticada)'],
  ['post', '/automation/recurring-candidates/dismiss', 'Automação', 'Ignorar candidato recorrente'],
  ['post', '/automation/recurring-candidates/create', 'Automação', 'Criar recorrente a partir de candidato'],
  ['get', '/automation/cleanup-report', 'Automação', 'Relatório de limpeza'],
  ['post', '/automation/accounts/merge', 'Automação', 'Fundir contas (sessão reautenticada)'],
  ['post', '/automation/people/merge', 'Automação', 'Fundir pessoas (sessão reautenticada)'],
  ['post', '/automation/categories/merge', 'Automação', 'Fundir categorias (sessão reautenticada)'],
  ['post', '/automation/tags/merge', 'Automação', 'Fundir tags (sessão reautenticada)'],
  ['post', '/automation/rules/cleanup', 'Automação', 'Limpar regras (sessão reautenticada)'],
  ['get', '/automation/category-recommendations', 'Automação', 'Categorias recomendadas em preview (nada criado/aplicado sem confirmação)'],
  ['post', '/automation/category-recommendations/confirm', 'Automação', 'Confirmar categoria recomendada: criar/usar semelhante e aplicar opcionalmente com undo (sessão reautenticada)'],
  ['post', '/automation/category-recommendations/dismiss', 'Automação', 'Rejeitar categoria recomendada (sessão reautenticada)'],
  ['get', '/automation/rules/audit', 'Automação', 'Auditar regras suspeitas (preview)'],
  ['post', '/automation/rules/audit/pause', 'Automação', 'Pausar regras auditadas (sessão reautenticada)'],
  ['post', '/automation/cleanup/undo/{batchId}', 'Automação', 'Desfazer limpeza (sessão reautenticada)'],
  ['post', '/automation/company-lookup/preview', 'Automação', 'Descoberta online opt-in só empresas: envia nome normalizado (Wikidata CC0) ou NIPC (VIES), preview sem aplicar'],
  ['post', '/automation/company-lookup/confirm', 'Automação', 'Confirmar descoberta: cria regra local (sessão reautenticada)'],
  ['post', '/imports/upload', 'Importação', 'Importar extrato (multipart)'],
  ['post', '/imports/preview', 'Importação', 'Pré-visualizar extrato (multipart)'],
  ['post', '/imports/upload-batch', 'Importação', 'Importar extratos em lote (multipart)'],
  ['post', '/imports/preview-batch', 'Importação', 'Pré-visualizar lote (multipart)'],
  ['get', '/imports/profiles', 'Importação', 'Perfis de importação'],
  ['post', '/imports/profiles', 'Importação', 'Criar perfil de importação'],
  ['delete', '/imports/profiles/{id}', 'Importação', 'Apagar perfil de importação'],
  ['get', '/imports/rule-suggestions', 'Importação', 'Sugestões de regras da importação'],
  ['get', '/imports/quarantine', 'Importação', 'Itens em quarentena'],
  ['get', '/imports/quarantine/count', 'Importação', 'Contagem da quarentena'],
  ['post', '/imports/quarantine/{id}/resolve', 'Importação', 'Resolver item da quarentena'],
  ['post', '/imports/quarantine/bulk-resolve', 'Importação', 'Resolver quarentena em lote (sessão reautenticada)'],
  ['post', '/imports/quarantine/bulk-undo', 'Importação', 'Desfazer lote da quarentena (sessão reautenticada)'],
  ['get', '/health', 'Sistema', 'Estado da app (read)'],
  ['get', '/modules', 'Sistema', 'Módulos e versão da API (read)'],
  ['get', '/openapi.json', 'Sistema', 'Este contrato OpenAPI 3.1 (read)'],
  ['get', '/audit', 'Sistema', 'Registo de auditoria'],
  ['post', '/audit/{id}/undo', 'Sistema', 'Desfazer ação auditada (409 UNDO_CONFLICT; force opcional)'],
  ['get', '/backup/download', 'Backup', 'Descarregar backup (sessão reautenticada)'],
  ['post', '/backup/download', 'Backup', 'Descarregar backup com opções (sessão reautenticada)'],
  ['get', '/backup/settings', 'Backup', 'Definições de backup'],
  ['put', '/backup/settings', 'Backup', 'Atualizar definições (sessão reautenticada)'],
  ['post', '/backup/run-now', 'Backup', 'Executar backup agora (sessão reautenticada)'],
  ['get', '/backup/recovery-kit', 'Backup', 'Kit de recuperação (sessão reautenticada)'],
  ['post', '/backup/recovery-kit/import', 'Backup', 'Importar kit de recuperação (sessão reautenticada)'],
  ['post', '/backup/restore', 'Backup', 'Restaurar backup (multipart; sessão reautenticada)'],
  ['get', '/security/status', 'Segurança', 'Estado de segurança'],
  ['get', '/security/diagnostic', 'Segurança', 'Diagnóstico anonimizado (agregados)'],
  ['post', '/security/delete-database', 'Segurança', 'Apagar base de dados (PIN fresco, só local)'],
  ['get', '/auth/status', 'Auth', 'Estado da sessão/bloqueio'],
  ['post', '/auth/pair', 'Auth', 'Emparelhar dispositivo com código'],
  ['post', '/auth/pairing-code', 'Auth', 'Gerar código de emparelhamento (sessão reautenticada)'],
  ['get', '/auth/sessions', 'Auth', 'Listar sessões'],
  ['delete', '/auth/sessions/{id}', 'Auth', 'Revogar sessão (sessão reautenticada)'],
  ['post', '/auth/logout', 'Auth', 'Terminar sessão'],
  ['post', '/auth/activity', 'Auth', 'Heartbeat de atividade real'],
  ['post', '/auth/lock', 'Auth', 'Bloquear sessão'],
  ['post', '/auth/unlock', 'Auth', 'Desbloquear com PIN'],
  ['post', '/auth/reauthenticate', 'Auth', 'Reautenticar com PIN (janela sensível)'],
  ['post', '/auth/pin', 'Auth', 'Definir/alterar PIN'],
  ['delete', '/auth/pin', 'Auth', 'Remover PIN (sessão reautenticada)'],
  ['get', '/auth/api-tokens', 'Auth', 'Listar acessos API (sessão reautenticada; nunca o token)'],
  ['post', '/auth/api-tokens', 'Auth', 'Criar acesso API read/write/admin (token só nesta resposta; admin nunca para agentes)'],
  ['delete', '/auth/api-tokens/{id}', 'Auth', 'Revogar acesso API (sessão reautenticada)'],
  ['get', '/vault/status', 'Cofre', 'Estado do Cofre'],
  ['post', '/vault/prepare', 'Cofre', 'Preparar Cofre (sessão reautenticada)'],
  ['post', '/vault/enable', 'Cofre', 'Ativar Cofre (sessão reautenticada)'],
  ['post', '/vault/unlock', 'Cofre', 'Desbloquear Cofre'],
  ['post', '/vault/lock', 'Cofre', 'Bloquear Cofre'],
  ['post', '/vault/disable', 'Cofre', 'Desativar Cofre (sessão reautenticada)'],
  ['post', '/vault/change-passphrase', 'Cofre', 'Alterar passphrase (sessão reautenticada)'],
  ['post', '/vault/rotate-dek', 'Cofre', 'Rodar chave de dados (sessão reautenticada)'],
  ['post', '/vault/delete-pre-vault-backup', 'Cofre', 'Apagar backup pré-Cofre (sessão reautenticada)'],
  ['post', '/vault/export-plain', 'Cofre', 'Exportar em claro (sessão reautenticada)']
];

const READ_AGGREGATES = new Set([
  '/health', '/modules', '/openapi.json',
  '/stats/dashboard', '/stats/overview', '/stats/periods',
  '/net-worth/summary', '/net-worth/snapshots',
  '/insights', '/insights/annual',
  '/reports/monthly', '/reports/annual', '/reports/irs', '/reports/subscriptions-cost'
]);
// Operações em massa/destrutivas com step-up em app.js: sessão reautenticada.
const STEP_UP = new Set([
  'post /transactions/bulk-delete', 'post /transactions/auto-link-transfers',
  'patch /transactions/bulk', 'post /transactions/bulk-undo',
  'post /transactions/auto-link-undo', 'post /automation/apply',
  'post /automation/triage/classify-group', 'post /automation/auto-organize',
  'post /automation/run-safe', 'post /automation/run',
  'post /automation/group-decision', 'post /automation/batch-review', 'post /automation/groups-bulk', 'post /automation/runs/{id}/undo',
  'post /automation/duplicates/exact-resolve', 'post /automation/duplicates/resolve',
  'post /automation/rules/cleanup', 'post /automation/rules/audit/pause', 'post /automation/accounts/merge',
  'post /automation/people/merge', 'post /automation/categories/merge',
  'post /automation/category-recommendations/confirm', 'post /automation/category-recommendations/dismiss',
  'post /automation/tags/merge', 'post /imports/quarantine/bulk-resolve',
  'post /imports/quarantine/bulk-undo', 'post /rules/apply',
  'post /debts/settlements/bulk', 'post /people/bulk', 'post /people/bulk-undo',
  'post /people/delete-undo', 'post /people/cleanup', 'post /people/cleanup-undo', 'post /people/{id}/link-transactions',
  'post /audit/{id}/undo', 'post /automation/undo/{batchId}',
  'post /automation/duplicates/undo/{batchId}', 'post /automation/cleanup/undo/{batchId}', 'post /automation/company-lookup/confirm',
  'delete /accounts/{id}', 'delete /categories/{id}', 'delete /tags/{id}',
  'delete /people/{id}', 'delete /goals/{id}', 'delete /investments/{id}',
  'delete /loans/{id}', 'post /imports/upload', 'post /imports/upload-batch',
  'post /investments/import-prices', 'post /planning/reconcile/confirm',
  'post /automation/duplicates/dismiss', 'post /automation/recurring-candidates/dismiss',
  'post /automation/recurring-candidates/create', 'post /debts/split',
  'post /debts/settlements', 'post /transactions/link',
  'get /reports/export.csv', 'get /insights/annual.csv'
]);
const SESSION_PREFIXES = ['/auth/', '/vault/', '/security/', '/backup/'];
const MULTIPART = new Set([
  'post /imports/upload', 'post /imports/preview', 'post /imports/upload-batch',
  'post /imports/preview-batch', 'post /backup/restore'
]);
const QUERY_PARAMS = {
  'get /stats/dashboard': [['month', 'string', 'Mês YYYY-MM (omissão: mês atual)']],
  'get /stats/overview': [
    ['mode', 'string', 'REAL_COST (omissão) ou CASH_FLOW'],
    ['startDate', 'string', 'Data inicial YYYY-MM-DD'], ['endDate', 'string', 'Data final YYYY-MM-DD'],
    ['accountIds', 'string', 'Ids de contas separados por vírgula']
  ],
  'get /stats/periods': [
    ['granularity', 'string', 'MONTH (omissão) ou YEAR'], ['mode', 'string', 'REAL_COST ou CASH_FLOW'],
    ['year', 'integer', 'Ano para granularidade MONTH']
  ],
  'get /reports/monthly': [['year', 'integer', 'Ano'], ['month', 'integer', 'Mês 1-12']],
  'get /reports/annual': [['year', 'integer', 'Ano']],
  'get /reports/irs': [['year', 'integer', 'Ano']],
  'get /insights/annual': [['year', 'integer', 'Ano']],
  'get /budgets/status': [['month', 'string', 'Mês YYYY-MM']],
  'get /planning/forecast': [['days', 'integer', 'Horizonte em dias']],
  'get /audit': [['limit', 'integer', 'Máximo de registos']]
};

const IDEMPOTENT_OPS = new Set([
  'post /imports/upload', 'post /imports/upload-batch', 'post /backup/restore',
  'post /security/delete-database', 'post /vault/prepare', 'post /vault/enable',
  'post /vault/disable', 'post /vault/change-passphrase', 'post /vault/rotate-dek',
  'post /vault/delete-pre-vault-backup', 'post /vault/export-plain'
]);

export function requiredScope(method, path) {
  if (method === 'get' && READ_AGGREGATES.has(path)) return 'read';
  if (STEP_UP.has(`${method} ${path}`)) return 'session';
  if (SESSION_PREFIXES.some((prefix) => path.startsWith(prefix))) return 'session';
  if (path.startsWith('/imports/') || path.startsWith('/audit') || path.endsWith('.csv')) return 'admin';
  if (method === 'delete') return 'admin';
  return 'write';
}

function pathParameters(path) {
  return [...path.matchAll(/\{(\w+)\}/g)].map((match) => ({
    name: match[1], in: 'path', required: true,
    schema: { type: match[1] === 'batchId' ? 'string' : 'integer' }
  }));
}

function operation(method, path, tag, summary) {
  const scope = requiredScope(method, path);
  const key = `${method} ${path}`;
  const parameters = pathParameters(path);
  for (const [name, type, description] of QUERY_PARAMS[key] || []) {
    parameters.push({ name, in: 'query', required: false, description, schema: { type } });
  }
  if (IDEMPOTENT_OPS.has(key)) {
    parameters.push({ $ref: '#/components/parameters/IdempotencyKey' });
  }
  const success = method === 'post' && !key.includes('undo') && !key.includes('preview')
    && !key.includes('classify') && !key.includes('apply') && !key.includes('simulators')
    && !key.includes('auth/') && !key.includes('vault/') && !key.includes('backup/')
    && !key.includes('security/') && !key.includes('automation/') && !key.includes('imports/')
    && !key.includes('link') && !key.includes('merge') && !key.includes('generate-bill')
    && !key.includes('confirm') && !key.includes('dismiss') && !key.includes('resolve')
    && !key.includes('create') ? '201' : '200';
  const op = {
    summary,
    tags: [tag],
    'x-min-scope': scope,
    security: scope === 'session'
      ? [{ cookieAuth: [] }, { sessionToken: [] }]
      : [{ bearerAuth: [] }, { cookieAuth: [] }, { sessionToken: [] }],
    responses: {
      [success]: { description: success === '201' ? 'Criado' : 'OK' },
      400: { $ref: '#/components/responses/BadRequest' },
      401: { $ref: '#/components/responses/Unauthorized' },
      403: { $ref: '#/components/responses/Forbidden' },
      ...(path.includes('{') ? { 404: { $ref: '#/components/responses/NotFound' } } : {}),
      ...(key.includes('undo') || key.includes('classify-group')
        ? { 409: { $ref: '#/components/responses/Conflict' } } : {}),
      423: { $ref: '#/components/responses/Locked' },
      429: { $ref: '#/components/responses/RateLimited' },
      503: { $ref: '#/components/responses/Unavailable' }
    }
  };
  if (parameters.length) op.parameters = parameters;
  if (['post', 'put', 'patch'].includes(method)) {
    op.requestBody = MULTIPART.has(key)
      ? {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: { file: { type: 'string', format: 'binary' } },
                additionalProperties: true
              }
            }
          }
        }
      : {
          required: false,
          content: {
            'application/json': {
              schema: { type: 'object', additionalProperties: true },
              description: 'Objeto JSON (campos por módulo em docs/api.md). Valores em cêntimos inteiros.'
            }
          }
        };
  }
  return op;
}

export function buildOpenApiSpec() {
  const paths = {};
  for (const [method, path, tag, summary] of ROUTES) {
    paths[path] = paths[path] || {};
    paths[path][method] = operation(method, path, tag, summary);
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Finanças API',
      version: API_VERSION,
      description: [
        'API-first local (PT-PT/EN): a UI e os agentes consomem o mesmo contrato /api/v1.',
        'Autenticação: sessão do dispositivo (cookie financas_session ou header X-Session-Token nas shells nativas)',
        'ou token por âmbito Authorization: Bearer fin_… (read/write/admin; admin nunca para agentes).',
        'Operações em massa/destrutivas exigem sessão reautenticada (step-up), mesmo com admin.',
        'EN: local API-first contract; scoped bearer tokens (read aggregates only, write without delete,',
        'admin never for agents); bulk/destructive operations require a reauthenticated device session.'
      ].join(' ')
    },
    servers: [
      { url: `/api/${API_VERSION}`, description: 'Contrato versionado (usar este)' },
      { url: '/api', description: 'Alias retrocompatível sem versão (deprecated; só clientes antigos)' }
    ],
    tags: [...new Set(ROUTES.map(([, , tag]) => tag))].map((name) => ({ name })),
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http', scheme: 'bearer',
          description: 'Token fin_… por âmbito (read/write/admin). Hash SHA-256 no servidor; token só aparece uma vez.'
        },
        cookieAuth: {
          type: 'apiKey', in: 'cookie', name: 'financas_session',
          description: 'Sessão do dispositivo (HttpOnly, SameSite=Strict).'
        },
        sessionToken: {
          type: 'apiKey', in: 'header', name: 'X-Session-Token',
          description: 'Mesma sessão nas shells nativas (Tauri/Capacitor).'
        }
      },
      parameters: {
        IdempotencyKey: {
          name: 'Idempotency-Key', in: 'header', required: false,
          description: 'Repetir o mesmo pedido com a mesma chave devolve a resposta original (Idempotency-Replayed).',
          schema: { type: 'string' }
        }
      },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: { type: 'string', description: 'Mensagem PT-PT para o utilizador.' },
            code: {
              type: 'string',
              description: 'Código estável quando existe (API_TOKEN_INVALID, API_SCOPE_FORBIDDEN, UNDO_CONFLICT, REAUTH_REQUIRED, SESSION_LOCKED, RESTORE_IN_PROGRESS).'
            },
            request_id: { type: ['string', 'null'] },
            details: { type: 'object', additionalProperties: true }
          }
        }
      },
      responses: {
        BadRequest: { description: 'Pedido/payload inválido', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Unauthorized: { description: 'Sem sessão ou token inválido/expirado (API_TOKEN_INVALID)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Forbidden: { description: 'Âmbito insuficiente (API_SCOPE_FORBIDDEN) ou step-up em falta (REAUTH_REQUIRED)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        NotFound: { description: 'Recurso não encontrado', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Conflict: { description: 'Conflito (UNDO_CONFLICT ou expected_count divergente); repetir undo com force:true só com confirmação', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Locked: { description: 'Sessão/Cofre bloqueado (SESSION_LOCKED)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        RateLimited: { description: 'Rate limit (read 120/min, write/admin 60/min por token)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Unavailable: { description: 'Restauro em curso (RESTORE_IN_PROGRESS)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }
      }
    },
    paths
  };
}

export const OPENAPI_ROUTES = ROUTES.map(([method, path]) => `${method} ${path}`);
