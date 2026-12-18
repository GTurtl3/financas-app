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
        changeOrigin: true,
        // Se API_TOKEN estiver definido no ambiente, o proxy injeta-o nos
        // pedidos ao backend. O token nunca chega ao browser/bundle.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            if (process.env.API_TOKEN) {
              proxyReq.setHeader('x-api-token', process.env.API_TOKEN);
            }
          });
        }
      }
    }
  }
});