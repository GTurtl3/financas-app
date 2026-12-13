// Imports
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Main Logic
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true
      }
    }
  }
});