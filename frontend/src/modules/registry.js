// Registo de módulos (frontend). Navegação e rotas são geradas a partir
// daqui; cada vista é carregada com import() dinâmico (code-splitting por
// módulo/rota, sem chunk monolítico).
import { Home, ArrowLeftRight, Inbox, BarChart3, LayoutGrid, Settings } from 'lucide-vue-next';

export const modules = [
  {
    id: 'financas',
    label: 'Finanças',
    enabled: true,
    nav: [
      { to: '/', label: 'Início', icon: Home },
      { to: '/movimentos', label: 'Movimentos', icon: ArrowLeftRight },
      { to: '/organizar', label: 'Organizar', icon: Inbox, showQuarantineBadge: true },
      { to: '/estatisticas', label: 'Análise', icon: BarChart3 },
      { to: '/mais', label: 'Mais', icon: LayoutGrid }
    ],
    routes: [
      { path: '/', name: 'dashboard', title: 'Início', load: () => import('../views/DashboardView.vue') },
      { path: '/movimentos', name: 'transactions', title: 'Movimentos', load: () => import('../views/TransactionsView.vue') },
      { path: '/organizar', name: 'organize', title: 'Organizar', load: () => import('../views/OrganizeView.vue') },
      { path: '/mais', name: 'more', title: 'Mais', load: () => import('../views/MoreView.vue') },
      { path: '/pessoas', name: 'people', title: 'Perfis', load: () => import('../views/PeopleDebtsView.vue') },
      { path: '/estatisticas', name: 'stats', title: 'Análise', load: () => import('../views/StatsView.vue') },
      { path: '/planeamento', name: 'planning', title: 'Planeamento', load: () => import('../views/PlanningView.vue') },
      { path: '/patrimonio', name: 'net-worth', title: 'Património', load: () => import('../views/NetWorthView.vue') },
      { path: '/objetivos', name: 'goals', title: 'Objetivos', load: () => import('../views/GoalsView.vue') },
      { path: '/investimentos', name: 'investments', title: 'Investimentos', load: () => import('../views/InvestmentsView.vue') },
      { path: '/creditos', name: 'loans', title: 'Créditos', load: () => import('../views/LoansView.vue') },
      { path: '/relatorios', name: 'reports', title: 'Relatórios', load: () => import('../views/ReportsView.vue') }
    ]
  },
  {
    id: 'sistema',
    label: 'Sistema',
    enabled: true,
    nav: [],
    routes: [
      { path: '/manutencao', name: 'maintenance', title: 'Manutenção', load: () => import('../views/MaintenanceView.vue') }
    ]
  }
];

export const enabledModules = modules.filter((m) => m.enabled);

export const navItems = enabledModules.flatMap((m) => m.nav);

export const maintenanceItem = {
  to: '/manutencao',
  label: 'Sistema',
  icon: Settings
};

export function moduleRoutes() {
  return enabledModules.flatMap((m) =>
    m.routes.map((r) => ({
      path: r.path,
      name: r.name,
      component: r.load,
      meta: { title: r.title, module: m.id }
    }))
  );
}
