// Imports
import { createRouter, createWebHistory } from 'vue-router';
import { moduleRoutes } from '../modules/registry.js';

// Rotas geradas a partir do registo de módulos (vistas lazy-loaded).
const routes = [
  ...moduleRoutes(),
  { path: '/importar', redirect: { path: '/manutencao', query: { tab: 'IMPORT' } } },
  { path: '/configuracoes', redirect: { path: '/manutencao', query: { tab: 'STRUCTURE' } } }
];

// Main Logic
const router = createRouter({
  history: createWebHistory(),
  routes
});

export default router;
