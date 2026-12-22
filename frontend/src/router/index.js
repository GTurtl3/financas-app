// Imports
import { createRouter, createWebHistory } from 'vue-router';
import { moduleRoutes } from '../modules/registry.js';

// Rotas geradas a partir do registo de módulos (vistas lazy-loaded).
const routes = [
  ...moduleRoutes(),
  // Backup saiu de Organizar para Mais → Sistema; a rota antiga redireciona.
  { path: '/backup', redirect: { path: '/manutencao', query: { tab: 'BACKUP' } } },
  { path: '/importar', redirect: { path: '/organizar', query: { tab: 'IMPORT' } } },
  { path: '/configuracoes', redirect: { path: '/organizar', query: { tab: 'STRUCTURE' } } },
  { path: '/:pathMatch(.*)*', redirect: '/' }
];

// Main Logic
const router = createRouter({
  history: createWebHistory(),
  routes
});

// Rota antiga do backup dentro de Organizar → Mais → Sistema.
router.beforeEach((to) => {
  if (to.path === '/organizar' && to.query.tab === 'BACKUP') {
    return { path: '/manutencao', query: { tab: 'BACKUP' } };
  }
  return true;
});

export default router;
