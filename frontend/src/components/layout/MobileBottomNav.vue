<script setup>
// --- Imports ---
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { RouterLink, useRoute } from 'vue-router';
import { navItems, morePaths } from './navItems.js';
import { formatCompactCount } from '../../utils/formatters.js';

// --- Public API ---
defineProps({ organizeCount: { type: Number, default: 0 }, organizeBreakdown: { type: Object, default: null } });

// --- Variables ---
const route = useRoute();

// --- Helper Methods ---
function isActive(path) {
  if (path === '/mais') return morePaths.includes(route.path);
  return route.path === path;
}
</script>

<template>
  <nav
    :aria-label="t('Navegação principal')"
    class="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(15,23,42,0.06)] lg:hidden"
  >
    <div class="mx-auto flex h-16 max-w-lg items-stretch">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        :aria-label="t(item.label)"
        class="relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-xs font-semibold"
        :class="isActive(item.to) ? 'text-positive-strong' : 'text-muted'"
      >
        <component :is="item.icon" class="h-5 w-5" aria-hidden="true" />
        <span class="max-w-full truncate" :title="t(item.label)">{{ t(item.label) }}</span>
        <span
          v-if="item.showOrganizeBadge && organizeCount > 0"
          class="absolute right-2 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning-solid px-1 text-xs font-bold text-warning-solid-ink"
          role="img" :aria-label="organizeBreakdown ? t('{0} por organizar: {1} em quarentena, {2} sem categoria, {3} sugestões', [organizeCount, organizeBreakdown.pending, organizeBreakdown.uncategorized, organizeBreakdown.suggestions ?? 0]) : t('{0} movimentos por organizar (quarentena ou sem categoria)', [organizeCount])"
        >{{ formatCompactCount(organizeCount) }}</span>
      </RouterLink>
    </div>
  </nav>
</template>
