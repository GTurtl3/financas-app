<script setup>
// Imports
import { RouterLink, useRoute } from 'vue-router';
import { navItems, maintenanceItem } from './navItems.js';

// Props
defineProps({
  quarantineCount: {
    type: Number,
    default: 0
  }
});

// Variables
const route = useRoute();

// Helper Methods
function isActive(path) {
  return route.path === path;
}
</script>

<template>
  <aside class="hidden w-64 shrink-0 flex-col bg-sidebar text-sidebar-ink lg:flex">
    <div class="border-b border-sidebar-line px-6 py-5">
      <p class="text-lg font-bold tracking-tight">FinançasApp</p>
      <p class="mt-0.5 text-xs text-sidebar-muted">Centro Financeiro Pessoal</p>
    </div>

    <nav aria-label="Navegação principal" class="flex-1 space-y-1 px-3 py-4">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item.to) ? 'page' : undefined"
        class="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
        :class="isActive(item.to)
          ? 'bg-primary text-primary-ink'
          : 'text-sidebar-ink/80 hover:bg-sidebar-hover hover:text-sidebar-ink'"
      >
        <component :is="item.icon" class="h-5 w-5 shrink-0" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <div class="space-y-3 border-t border-sidebar-line px-3 py-4">
      <RouterLink
        :to="maintenanceItem.to"
        :aria-current="isActive(maintenanceItem.to) ? 'page' : undefined"
        class="flex min-h-11 items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
        :class="isActive(maintenanceItem.to)
          ? 'bg-primary text-primary-ink'
          : 'text-sidebar-ink/80 hover:bg-sidebar-hover hover:text-sidebar-ink'"
      >
        <span class="flex items-center gap-3">
          <component :is="maintenanceItem.icon" class="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{{ maintenanceItem.label }}</span>
        </span>
        <span
          v-if="quarantineCount > 0"
          class="rounded-full bg-warning-solid px-2 py-0.5 text-xs font-semibold text-warning-solid-ink"
          :aria-label="`${quarantineCount} movimentos em quarentena`"
        >
          {{ quarantineCount }}
        </span>
      </RouterLink>

      <p class="px-3 text-xs text-sidebar-muted">Base de dados local · EUR</p>
    </div>
  </aside>
</template>
