<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { RouterLink, useRoute } from 'vue-router';
import { Home, ArrowLeftRight, Users, BarChart3, Plus } from 'lucide-vue-next';

// Emits
const emit = defineEmits(['quick-add']);

// Variables
const route = useRoute();

const leftItems = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/movimentos', label: 'Movimentos', icon: ArrowLeftRight }
];

const rightItems = [
  { to: '/pessoas', label: 'Perfis', icon: Users },
  { to: '/estatisticas', label: 'Análise', icon: BarChart3 }
];

// Helper Methods
function isActive(path) {
  return route.path === path;
}
</script>

<template>
  <nav
    :aria-label="t('Navegação principal')"
    class="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface border-t border-line px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(15,23,42,0.06)]"
  >
    <div class="flex items-center justify-around h-16 max-w-lg mx-auto">
      <RouterLink
        v-for="item in leftItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        class="flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors"
        :class="isActive(item.to) ? 'text-positive' : 'text-muted'"
      >
        <component :is="item.icon" class="w-5 h-5" aria-hidden="true" />
        <span>{{ t(item.label) }}</span>
      </RouterLink>

      <button
        type="button"
        :aria-label="t('Novo movimento rápido')"
        class="mx-2 -mt-5 w-14 h-14 rounded-full bg-primary text-primary-ink shadow-lg flex items-center justify-center hover:bg-primary-hover active:scale-95 transition-transform shrink-0"
        @click="emit('quick-add')"
      >
        <Plus class="w-6 h-6" aria-hidden="true" />
      </button>

      <RouterLink
        v-for="item in rightItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        class="flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors"
        :class="isActive(item.to) ? 'text-positive' : 'text-muted'"
      >
        <component :is="item.icon" class="w-5 h-5" aria-hidden="true" />
        <span>{{ t(item.label) }}</span>
      </RouterLink>
    </div>
  </nav>
</template>