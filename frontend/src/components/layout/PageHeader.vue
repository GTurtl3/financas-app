<script setup>
// Cabeçalho de página do design system: título h1 único, descrição e
// breadcrumb opcional (Mais › página) para áreas secundárias — hierarquia
// visível sem repetir navegação (benchmark Monarch/Material 3).
import { RouterLink } from 'vue-router';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
// --- Public API ---
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  parentLabel: { type: String, default: '' },
  parentTo: { type: String, default: '' }
});
</script>

<template>
  <header class="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
    <div class="min-w-0">
      <nav v-if="parentLabel && parentTo" :aria-label="t('Navegação estrutural')" class="mb-1">
        <ol class="flex flex-wrap items-center gap-1 text-sm text-muted">
          <li>
            <RouterLink :to="parentTo" class="inline-flex min-h-11 items-center rounded-lg px-1 font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">{{ parentLabel }}</RouterLink>
          </li>
          <li aria-hidden="true">›</li>
          <li aria-current="page" class="px-1 font-medium text-ink">{{ title }}</li>
        </ol>
      </nav>
      <h1 class="break-words text-2xl font-bold tracking-tight text-ink">{{ title }}</h1>
      <p v-if="description" class="mt-1 max-w-2xl text-sm leading-6 text-muted">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="flex min-w-0 flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </header>
</template>
