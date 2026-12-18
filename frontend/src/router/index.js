// Imports
import { createRouter, createWebHistory } from 'vue-router';
import DashboardView from '../views/DashboardView.vue';
import TransactionsView from '../views/TransactionsView.vue';
import PeopleDebtsView from '../views/PeopleDebtsView.vue';
import StatsView from '../views/StatsView.vue';
import MaintenanceView from '../views/MaintenanceView.vue';
import PlanningView from '../views/PlanningView.vue';

// Variables
const routes = [
  { path: '/', name: 'dashboard', component: DashboardView, meta: { title: 'Início' } },
  { path: '/movimentos', name: 'transactions', component: TransactionsView, meta: { title: 'Movimentos' } },
  { path: '/pessoas', name: 'people', component: PeopleDebtsView, meta: { title: 'Perfis' } },
  { path: '/estatisticas', name: 'stats', component: StatsView, meta: { title: 'Análise' } },
  { path: '/planeamento', name: 'planning', component: PlanningView, meta: { title: 'Planeamento' } },
  { path: '/manutencao', name: 'maintenance', component: MaintenanceView, meta: { title: 'Manutenção' } },
  { path: '/importar', redirect: { path: '/manutencao', query: { tab: 'IMPORT' } } },
  { path: '/configuracoes', redirect: { path: '/manutencao', query: { tab: 'STRUCTURE' } } }
];

// Main Logic
const router = createRouter({
  history: createWebHistory(),
  routes
});

export default router;