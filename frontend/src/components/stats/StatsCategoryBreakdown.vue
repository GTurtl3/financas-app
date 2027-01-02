<script setup>
// Despesas por categoria: gráfico + lista acionável para Movimentos.
import { RouterLink } from 'vue-router';
import { useI18n } from '../../i18n/index.js';
import { formatCents, formatLocaleNumber, maskSensitiveText } from '../../utils/formatters.js';
import CategoryDoughnutChart from './CategoryDoughnutChart.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
const { t } = useI18n();

defineProps({
  categories: { type: Array, default: () => [] },
  subtitle: { type: String, default: '' },
  drilldownPeriod: { type: String, default: null },
  linkFor: { type: Function, required: true }
});
const emit = defineEmits(['clear-filter']);
</script>

<template>
  <UiCard class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold text-ink">{{ t('Despesas por Categoria') }}</h2>
        <p class="text-xs text-muted">{{ subtitle }} · {{ t('contagens só de despesas no período/modo selecionado; Organizar conta despesas/entradas de todos os anos') }}</p>
      </div>
      <UiButton v-if="drilldownPeriod" variant="ghost"
        class="px-2 py-1 text-xs font-medium text-accent hover:bg-transparent hover:underline"
        @click="emit('clear-filter')">
        {{ t('Limpar filtro') }}
      </UiButton>
    </div>

    <CategoryDoughnutChart :categories="categories" />

    <div v-if="categories.length > 0" class="divide-y divide-line pt-2">
      <RouterLink v-for="cat in categories" :key="cat.category_name" :to="linkFor(cat)"
        class="flex min-h-11 items-center justify-between gap-2 py-2 text-xs hover:bg-surface-2"
        :aria-label="t('Ver movimentos de {0} no período selecionado', [maskSensitiveText(cat.category_name)])">
        <span class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full" :style="{ backgroundColor: cat.category_color }" aria-hidden="true"></span>
          <span class="font-medium text-ink">{{ maskSensitiveText(cat.category_name) }}</span>
          <span class="text-muted">({{ cat.transaction_count }})</span>
        </span>
        <span class="flex items-center gap-3">
          <span class="text-muted">{{ formatLocaleNumber(cat.percentage, 1) }}%</span>
          <span class="font-semibold text-ink w-20 text-right">{{ formatCents(cat.total_amount) }}</span>
        </span>
      </RouterLink>
    </div>
  </UiCard>
</template>
