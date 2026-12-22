// Imports
import { createApp } from 'vue';
import App from './App.vue';
import router from './router/index.js';
import './style.css';
import { initI18n } from './i18n/index.js';
import { isNativeShell } from './services/runtimeConfig.js';

// Main Logic
// Só o dicionário do idioma ativo é carregado (lazy); montar depois
// evita flash de PT-PT em modo EN.
initI18n().finally(() => {
  createApp(App).use(router).mount('#app');
});
// PWA: service worker só em produção (Docker/instalador), nunca em dev.
if (import.meta.env.PROD && !isNativeShell() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // updateViaCache none: o browser vai sempre buscar o sw.js novo, para
    // uma atualização da app não ficar presa na UI antiga.
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => {});
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      // Nunca recarregar a meio de um formulário/modal: adia até a página
      // ficar livre (sem modal aberto nem campo focado com texto).
      const busy = () => document.querySelector('[role="dialog"], [aria-modal="true"]')
        || (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)
          && document.activeElement.value);
      const reloadWhenFree = () => {
        if (reloading) return;
        if (busy()) { setTimeout(reloadWhenFree, 5000); return; }
        reloading = true;
        window.location.reload();
      };
      reloadWhenFree();
    });
  });
}
