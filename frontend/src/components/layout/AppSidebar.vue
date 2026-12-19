<script setup>
// --- Imports ---
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { RouterLink, useRoute } from 'vue-router';
import { Plus } from 'lucide-vue-next';
import { navItems } from './navItems.js';
import { formatCompactCount } from '../../utils/formatters.js';
import LanguageSwitcher from './LanguageSwitcher.vue';

// --- Public API ---
defineProps({ organizeCount: { type: Number, default: 0 }, organizeBreakdown: { type: Object, default: null } });
const emit = defineEmits(['quick-add']);

// --- Variables ---
const route = useRoute();
const morePaths = ['/mais', '/pessoas', '/planeamento', '/patrimonio', '/objetivos', '/investimentos', '/creditos', '/relatorios', '/manutencao'];

// --- Helper Methods ---
function isActive(path) {
  if (path === '/mais') return morePaths.includes(route.path);
  return route.path === path;
}
</script>

<template>
  <aside class="hidden w-64 shrink-0 flex-col bg-sidebar text-sidebar-ink lg:flex">
    <div class="border-b border-sidebar-line px-6 py-5">
      <p class="text-lg font-bold tracking-tight">{{ t('FinançasApp') }}</p>
      <p class="mt-0.5 text-xs text-sidebar-muted">{{ t('Centro Financeiro Pessoal') }}</p>
    </div>

    <div class="px-3 pt-4">
      <button type="button" class="btn-primary w-full" @click="emit('quick-add')">
        <Plus class="h-5 w-5" aria-hidden="true" />
        {{ t('Novo movimento') }}
      </button>
    </div>

    <nav :aria-label="t('Navegação principal')" class="flex-1 space-y-1 px-3 py-4">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        class="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
        :class="isActive(item.to) ? 'bg-primary text-primary-ink' : 'text-sidebar-ink/80 hover:bg-sidebar-hover hover:text-sidebar-ink'"
      >
        <component :is="item.icon" class="h-5 w-5 shrink-0" aria-hidden="true" />
        <span class="flex-1">{{ t(item.label) }}</span>
        <span
          v-if="item.showOrganizeBadge && organizeCount > 0"
          class="rounded-full bg-warning-solid px-2 py-0.5 text-xs font-semibold text-warning-solid-ink"
          :aria-label="organizeBreakdown ? t('{0} por organizar: {1} em quarentena, {2} sem categoria, {3} sugestões', [organizeCount, organizeBreakdown.pending, organizeBreakdown.uncategorized, organizeBreakdown.suggestions ?? 0]) : t('{0} movimentos por organizar (quarentena ou sem categoria)', [organizeCount])"
        >{{ formatCompactCount(organizeCount) }}</span>
      </RouterLink>
    </nav>

    <div class="space-y-3 border-t border-sidebar-line px-3 py-4">
      <p class="px-3 text-xs text-sidebar-muted">{{ t('Base de dados local · EUR') }}</p>
      <LanguageSwitcher />
    </div>
  </aside>
</template>
