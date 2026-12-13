// Imports
import { createApp } from 'vue';
import App from './App.vue';
import router from './router/index.js';
import './style.css';

// Main Logic
createApp(App).use(router).mount('#app');