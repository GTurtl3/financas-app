<script setup>
// Imports
import { RouterLink, useRoute } from 'vue-router';
import { Home, ArrowLeftRight, Users, BarChart3, Settings } from 'lucide-vue-next';

// Props
defineProps({
  quarantineCount: { type: Number, default: 0 }
});

// Variables
const route = useRoute();

const dailyItems = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/movimentos', label: 'Movimentos', icon: ArrowLeftRight },
  { to: '/pessoas', label: 'Perfis', icon: Users },
  { to: '/estatisticas', label: 'Análise', icon: BarChart3 }
];

// Helper Methods
function isActive(path) {
  return route.path === path;
}
</script>

<template>
  <aside class="hidden md:flex w-64 shrink-0 bg-slate-900 text-slate-100 flex-col h-screen">
    <div class="px-6 py-5 border-b border-slate-800">
      <h1 class="text-lg font-bold tracking-tight text-white">FinançasApp</h1>
      <p class="text-xs text-slate-400 mt-0.5">Centro Financeiro Pessoal</p>
    </div>

    <nav class="flex-1 px-3 py-4 space-y-1">
      <RouterLink
        v-for="item in dailyItems"
        :key="item.to"
        :to="item.to"
        class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors"
        :class="isActive(item.to)
          ? 'bg-emerald-600 text-white'
          : 'text-slate-300 hover:bg-slate-800 hover:text-white'"
      >
        <component :is="item.icon" class="w-4 h-4 shrink-0" />
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <div class="px-3 py-4 border-t border-slate-800 space-y-3">
      <RouterLink
        to="/manutencao"
        class="flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors"
        :class="isActive('/manutencao')
          ? 'bg-emerald-600 text-white'
          : 'text-slate-300 hover:bg-slate-800 hover:text-white'"
      >
        <span class="flex items-center gap-3">
          <Settings class="w-4 h-4 shrink-0" />
          <span>Manutenção</span>
        </span>
        <span
          v-if="quarantineCount > 0"
          class="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-400 text-slate-950"
        >
          {{ quarantineCount }}
        </span>
      </RouterLink>

      <p class="px-3 text-[11px] text-slate-400">Base de dados local · EUR</p>
    </div>
  </aside>
</template>