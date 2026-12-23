// Vitest (dev-only): testes de componentes Ui*, seleção em lote e
// formatação/rótulos de métricas. Sem addons nativos; jsdom puro.
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.spec.js']
  }
});
