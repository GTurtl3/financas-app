// Imports
import { createRouter, createWebHistory } from 'vue-router';
import DashboardView from '../views/DashboardView.vue';
import TransactionsView from '../views/TransactionsView.vue';
import ImportQuarantineView from '../views/ImportQuarantineView.vue';
import PeopleDebtsView from '../views/PeopleDebtsView.vue';
import StatsView from '../views/StatsView.vue';
import SettingsView from '../views/SettingsView.vue';

// Variables
const routes = [
  { path: '/', name: 'dashboard', component: DashboardView },
  { path: '/movimentos', name: 'transactions', component: TransactionsView },
  { path: '/importar', name: 'import', component: ImportQuarantineView },
  { path: '/pessoas', name: 'people', component: PeopleDebtsView },
  { path: '/estatisticas', name: 'stats', component: StatsView },
  { path: '/configuracoes', name: 'settings', component: SettingsView }
];

// Main Logic
const router = createRouter({
  history: createWebHistory(),
  routes
});

export default router;
