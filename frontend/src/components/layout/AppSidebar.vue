<script setup>
// --- Imports ---
import { ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { RouterLink, useRoute } from 'vue-router';
import { Home, PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-vue-next';
import { navItems, morePaths } from './navItems.js';
import { formatCompactCount } from '../../utils/formatters.js';
import LanguageSwitcher from './LanguageSwitcher.vue';
import PrivacyToggle from './PrivacyToggle.vue';
import ShortcutHelp from './ShortcutHelp.vue';
import { Lock } from 'lucide-vue-next';

// --- Public API ---
defineProps({ organizeCount: { type: Number, default: 0 }, organizeBreakdown: { type: Object, default: null }, pinSet: { type: Boolean, default: false }, locking: { type: Boolean, default: false } });
const emit = defineEmits(['quick-add', 'lock']);

// --- Variables ---
const route = useRoute();
const STORAGE_KEY = 'financas-sidebar-collapsed';
const collapsed = ref(false);
try { collapsed.value = localStorage.getItem(STORAGE_KEY) === '1'; } catch { /* preferência opcional */ }

// --- Helper Methods ---
function isActive(path) {
  if (path === '/mais') return morePaths.includes(route.path);
  return route.path === path;
}
function toggleCollapsed() {
  collapsed.value = !collapsed.value;
  try { localStorage.setItem(STORAGE_KEY, collapsed.value ? '1' : '0'); } catch { /* preferência opcional */ }
}
</script>

<template>
  <aside
    class="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden bg-sidebar text-sidebar-ink transition-[width] duration-300 ease-in-out motion-reduce:transition-none lg:flex"
    :class="collapsed ? 'w-[4.5rem]' : 'w-64'"
    :data-collapsed="collapsed"
  >
    <div class="flex shrink-0 items-start justify-between gap-2 border-b border-sidebar-line px-3 py-4" :class="collapsed ? 'flex-col items-center' : 'px-6'">
      <RouterLink
        to="/"
        class="flex min-h-11 min-w-0 items-center rounded-lg transition-colors hover:text-sidebar-ink"
        :class="collapsed ? 'min-w-11 justify-center' : ''"
        :aria-label="t('Início')"
        :title="t('Início')"
      >
        <Home v-if="collapsed" class="h-5 w-5 shrink-0" aria-hidden="true" />
        <span v-else class="min-w-0 overflow-hidden whitespace-nowrap">
          <span class="block truncate text-lg font-bold tracking-tight">{{ t('FinançasApp') }}</span>
          <span class="mt-0.5 block truncate text-xs text-sidebar-muted" :title="t('Centro Financeiro Pessoal')">{{ t('Centro Financeiro Pessoal') }}</span>
        </span>
      </RouterLink>
      <button
        type="button"
        class="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-sidebar-ink/80 transition-colors hover:bg-sidebar-hover hover:text-sidebar-ink"
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? t('Expandir menu lateral') : t('Recolher menu lateral')"
        :title="collapsed ? t('Expandir menu lateral') : t('Recolher menu lateral')"
        @click="toggleCollapsed"
      >
        <component :is="collapsed ? PanelLeftOpen : PanelLeftClose" class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>

    <div class="shrink-0 px-3 pt-3">
      <button
        type="button"
        class="btn-primary w-full overflow-hidden whitespace-nowrap"
        :class="collapsed ? 'justify-center px-0' : ''"
        :aria-label="t('Novo movimento')"
        :title="t('Novo movimento')"
        @click="emit('quick-add')"
      >
        <Plus class="h-5 w-5 shrink-0" aria-hidden="true" />
        <span v-if="!collapsed" class="min-w-0 truncate">{{ t('Novo movimento') }}</span>
      </button>
    </div>

    <nav :aria-label="t('Navegação principal')" class="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-3">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :aria-label="t(item.label)"
        :title="t(item.label)"
        class="relative flex min-h-11 items-center gap-3 overflow-hidden whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
        :class="[isActive(item.to) ? 'bg-primary text-primary-ink' : 'text-sidebar-ink/80 hover:bg-sidebar-hover hover:text-sidebar-ink', collapsed ? 'justify-center px-0' : '']"
      >
        <component :is="item.icon" class="h-5 w-5 shrink-0" aria-hidden="true" />
        <span v-if="!collapsed" class="min-w-0 flex-1 truncate">{{ t(item.label) }}</span>
        <span
          v-if="item.showOrganizeBadge && organizeCount > 0 && !collapsed"
          class="rounded-full bg-warning-solid px-2 py-0.5 text-xs font-semibold text-warning-solid-ink"
          role="img" :aria-label="organizeBreakdown ? t('{0} por organizar: {1} em quarentena, {2} sem categoria, {3} sugestões', [organizeCount, organizeBreakdown.pending, organizeBreakdown.uncategorized, organizeBreakdown.suggestions ?? 0]) : t('{0} movimentos por organizar (quarentena ou sem categoria)', [organizeCount])"
        >{{ formatCompactCount(organizeCount) }}</span>
        <span
          v-else-if="item.showOrganizeBadge && organizeCount > 0"
          class="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-warning-solid"
          role="img" :aria-label="organizeBreakdown ? t('{0} por organizar: {1} em quarentena, {2} sem categoria, {3} sugestões', [organizeCount, organizeBreakdown.pending, organizeBreakdown.uncategorized, organizeBreakdown.suggestions ?? 0]) : t('{0} movimentos por organizar (quarentena ou sem categoria)', [organizeCount])"
        />
      </RouterLink>
    </nav>

    <div class="shrink-0 space-y-2 overflow-hidden border-t border-sidebar-line px-3 py-3">
      <p v-if="!collapsed" class="truncate px-3 text-xs text-sidebar-muted" :title="t('Base de dados local · EUR')">{{ t('Base de dados local · EUR') }}</p>
      <div class="flex flex-wrap items-center gap-1" :class="collapsed ? 'flex-col' : ''">
        <PrivacyToggle on-dark :icon-only="collapsed" />
        <button type="button" class="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium hover:bg-sidebar-hover" :disabled="locking" :title="pinSet ? t('Bloquear agora') : t('Define um PIN em Sistema para bloquear')" :aria-label="t('Bloquear')" @click="emit('lock')">
          <Lock class="h-5 w-5" aria-hidden="true" /><span v-if="!collapsed">{{ t('Bloquear') }}</span>
        </button>
        <ShortcutHelp :icon-only="collapsed" />
      </div>
      <LanguageSwitcher :compact="collapsed" />
    </div>
  </aside>
</template>
