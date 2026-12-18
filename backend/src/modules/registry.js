// Registo de módulos do gestor pessoal.
// Cada módulo declara manifesto (id, label, rotas API, permissões do agente).
// Adicionar um módulo = registar aqui + routes/controllers/services próprios,
// sem tocar no núcleo (app.js monta a partir deste registo).

export const API_VERSION = 'v1';

export const modules = [
  {
    id: 'financas',
    label: 'Finanças',
    description: 'Contas, movimentos, planeamento, orçamentos e insights.',
    enabled: true,
    // Permissões do agente local por módulo: ler / propor / executar.
    // Executar exige sempre aprovação explícita na UI.
    agentPermissions: { read: true, propose: true, execute: false },
    routes: [
      { mount: '/accounts', router: 'accountRoutes' },
      { mount: '/categories', router: 'categoryRoutes' },
      { mount: '/rules', router: 'ruleRoutes' },
      { mount: '/transactions', router: 'transactionRoutes' },
      { mount: '/imports', router: 'importRoutes' },
      { mount: '/people', router: 'personRoutes' },
      { mount: '/debts', router: 'debtRoutes' },
      { mount: '/stats', router: 'statsRoutes' },
      { mount: '/insights', router: 'insightsRoutes' },
      { mount: '/automation', router: 'automationRoutes' },
      { mount: '/tags', router: 'tagRoutes' },
      { mount: '/planning', router: 'planningRoutes' },
      { mount: '/budgets', router: 'budgetRoutes' },
      { mount: '/net-worth', router: 'netWorthRoutes' },
      { mount: '/goals', router: 'goalRoutes' },
      { mount: '/investments', router: 'investmentRoutes' },
      { mount: '/loans', router: 'loanRoutes' },
      { mount: '/reports', router: 'reportRoutes' }
    ]
  },
  {
    id: 'sistema',
    label: 'Sistema',
    description: 'Saúde da app, backup, auditoria e manutenção.',
    enabled: true,
    agentPermissions: { read: true, propose: false, execute: false },
    routes: [
      { mount: '/health', router: 'healthRoutes' },
      { mount: '/backup', router: 'backupRoutes' },
      { mount: '/audit', router: 'auditRoutes' }
    ]
  }
];

export function listModules() {
  return modules.map(({ routes, ...manifest }) => ({
    ...manifest,
    apiBase: `/api/${API_VERSION}`,
    endpoints: routes.map((r) => r.mount)
  }));
}
