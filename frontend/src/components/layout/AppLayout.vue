<script setup>
// Imports
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import AppSidebar from './AppSidebar.vue';
import { navItems } from './navItems.js';
import { importService } from '../../services/importService.js';

// Variables
const route = useRoute();
const quarantineCount = ref(0);

// Helper Methods
async function refreshQuarantineCount() {
  try {
    const res = await importService.getQuarantineCount();
    quarantineCount.value = res.pending || 0;
  } catch {
    quarantineCount.value = 0;
  }
}

function isActive(path) {
  return route.path === path;
}

// Lifecycle
onMounted(() => {
  refreshQuarantineCount();
  window.addEventListener('quarantine-updated', refreshQuarantineCount);
});

onUnmounted(() => {
  window.removeEventListener('quarantine-updated', refreshQuarantineCount);
});

watch(() => route.fullPath, refreshQuarantineCount);
</script>

<template>
  <div class="flex h-dvh overflow-hidden bg-app">
    <a href="#conteudo" class="skip-link">Saltar para o conteúdo</a>

    <AppSidebar :quarantine-count="quarantineCount" />

    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Barra superior + navegação em ecrãs pequenos -->
      <header class="shrink-0 bg-sidebar text-sidebar-ink lg:hidden">
        <div class="flex items-center justify-between px-4 py-3">
          <p class="text-base font-bold tracking-tight">FinançasApp</p>
          <p class="text-xs text-sidebar-muted">Dados locais · EUR</p>
        </div>
        <nav
          aria-label="Navegação principal"
          class="flex gap-1 overflow-x-auto px-3 pb-3 [-webkit-overflow-scrolling:touch]"
        >
          <RouterLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            class="flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
            :class="isActive(item.to)
              ? 'bg-primary text-primary-ink'
              : 'text-sidebar-ink/80 hover:bg-sidebar-hover hover:text-sidebar-ink'"
          >
            <component :is="item.icon" class="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{{ item.label }}</span>
            <span
              v-if="item.showQuarantineBadge && quarantineCount > 0"
              class="rounded-full bg-warning-solid px-2 py-0.5 text-xs font-semibold text-warning-solid-ink"
              :aria-label="`${quarantineCount} movimentos em quarentena`"
            >
              {{ quarantineCount }}
            </span>
          </RouterLink>
        </nav>
      </header>

      <main id="conteudo" tabindex="-1" class="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
        <div class="mx-auto max-w-7xl">
          <slot />
        </div>
      </main>
    </div>
  </div>
</template>
