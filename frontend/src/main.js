// Imports
import { createApp } from 'vue';
import App from './App.vue';
import router from './router/index.js';
import './style.css';

// Main Logic
createApp(App).use(router).mount('#app');
// PWA: service worker só em produção (Docker/instalador), nunca em dev.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
