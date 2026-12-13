<script setup>
// Imports
import { RouterLink, useRoute } from 'vue-router';
import {
  LayoutDashboard,
  ArrowLeftRight,
  UploadCloud,
  Users,
  BarChart3,
  Settings
} from 'lucide-vue-next';

// Props
defineProps({
  quarantineCount: {
    type: Number,
    default: 0
  }
});

// Variables
const route = useRoute();

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/movimentos', label: 'Movimentos', icon: ArrowLeftRight },
  { to: '/importar', label: 'Importar & Quarentena', icon: UploadCloud, showQuarantineBadge: true },
  { to: '/pessoas', label: 'Pessoas & Dívidas', icon: Users },
  { to: '/estatisticas', label: 'Estatísticas', icon: BarChart3 },
  { to: '/configuracoes', label: 'Configurações', icon: Settings }
];

// Helper Methods
function isActive(path) {
  return route.path === path;
}
</script>

<template>
  <aside class="w-64 shrink-0 bg-slate-900 text-slate-100 flex flex-col min-h-screen">
    <div class="px-6 py-5 border-b border-slate-800">
      <h1 class="text-lg font-bold tracking-tight text-white">FinançasApp</h1>
      <p class="text-xs text-slate-400 mt-0.5">Gestão Pessoal & Dívidas</p>
    </div>

    <nav class="flex-1 px-3 py-4 space-y-1">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        class="flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors"
        :class="isActive(item.to)
          ? 'bg-emerald-600 text-white'
          : 'text-slate-300 hover:bg-slate-800 hover:text-white'"
      >
        <span class="flex items-center gap-3">
          <component :is="item.icon" class="w-4 h-4 shrink-0" />
          <span>{{ item.label }}</span>
        </span>

        <span
          v-if="item.showQuarantineBadge && quarantineCount > 0"
          class="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-500 text-slate-950"
        >
          {{ quarantineCount }}
        </span>
      </RouterLink>
    </nav>

    <div class="px-6 py-4 border-t border-slate-800 text-xs text-slate-400">
      Base de dados local · EUR
    </div>
  </aside>
</template>