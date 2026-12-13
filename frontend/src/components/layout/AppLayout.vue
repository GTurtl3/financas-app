<script setup>
// Imports
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppSidebar from './AppSidebar.vue';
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
  <div class="h-screen overflow-hidden flex bg-slate-50">
    <AppSidebar :quarantine-count="quarantineCount" />

    <main class="flex-1 min-w-0 overflow-y-auto p-6 lg:p-8">
      <div class="max-w-7xl mx-auto">
        <slot />
      </div>
    </main>
  </div>
</template>