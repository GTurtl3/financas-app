<script setup>
// Alternadores e filtros da Análise em UiSegmentedControl/UiSelect/UiInput.
import { computed } from 'vue';
import { useI18n } from '../../i18n/index.js';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiInput from '../ui/UiInput.vue';
import UiSegmentedControl from '../ui/UiSegmentedControl.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

const props = defineProps({
  viewMode: { type: String, required: true },
  mode: { type: String, required: true },
  filters: { type: Object, required: true },
  accounts: { type: Array, default: () => [] },
  selectedYear: { type: Number, required: true },
  availableYears: { type: Array, default: () => [] }
});
const emit = defineEmits(['view-mode', 'mode', 'reload', 'preset', 'update:selectedYear']);
const viewOptions = computed(() => [
  { value: 'MONTH', label: t('Mensal') },
  { value: 'YEAR', label: t('Anual') },
  { value: 'CUSTOM', label: t('Personalizado') }
]);
const modeOptions = computed(() => [
  { value: 'REAL_COST', label: t('Custo Real') },
  { value: 'CASH_FLOW', label: t('Fluxo de Caixa') }
]);
const presetOptions = computed(() => [
  { value: 'THIS_MONTH', label: t('Este mês') },
  { value: 'THIS_YEAR', label: t('Este ano') },
  { value: 'ALL', label: t('Tudo') }
]);
function onYearChange(year) {
  emit('update:selectedYear', Number(year));
  emit('reload', true);
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-3">
      <UiSegmentedControl :model-value="viewMode" :options="viewOptions"
        :aria-label="t('Vista temporal')" @change="emit('view-mode', $event)" />
      <UiSegmentedControl variant="ink" :model-value="mode" :options="modeOptions"
        :aria-label="t('Modo de cálculo')" @change="emit('mode', $event)" />
    </div>

    <UiCard :padded="false" class="flex flex-wrap items-center justify-between gap-3 p-4">
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <div v-if="viewMode === 'MONTH'" class="flex items-center gap-2">
          <span class="text-xs font-medium text-ink-2" aria-hidden="true">{{ t('Ano:') }}</span>
          <UiSelect :model-value="selectedYear" :aria-label="t('Ano:')"
            input-class="w-auto px-3 py-1.5 text-xs font-semibold shadow-none" @change="onYearChange">
            <option v-if="availableYears.length === 0" :value="selectedYear">{{ selectedYear }}</option>
            <option v-for="yr in availableYears" :key="yr" :value="yr">{{ yr }}</option>
          </UiSelect>
        </div>

        <template v-if="viewMode === 'CUSTOM'">
          <div class="flex items-center gap-1.5">
            <span class="text-xs text-muted" aria-hidden="true">{{ t('De:') }}</span>
            <UiInput v-model="props.filters.startDate" type="date" :aria-label="t('Data inicial')"
              input-class="px-2.5 py-1.5 text-xs shadow-none" @change="emit('reload', false)" />
          </div>
          <div class="flex items-center gap-1.5">
            <span class="text-xs text-muted" aria-hidden="true">{{ t('Até:') }}</span>
            <UiInput v-model="props.filters.endDate" type="date" :aria-label="t('Data final')"
              input-class="px-2.5 py-1.5 text-xs shadow-none" @change="emit('reload', false)" />
          </div>
        </template>

        <UiSelect v-model="props.filters.accountId" :aria-label="t('Filtrar por conta')"
          input-class="w-auto px-3 py-1.5 text-xs shadow-none" @change="emit('reload', false)">
          <option value="">{{ t('Todas as contas') }}</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </UiSelect>
      </div>

      <div v-if="viewMode === 'CUSTOM'" class="flex items-center gap-1.5">
        <UiButton v-for="preset in presetOptions" :key="preset.value"
          class="rounded-md px-2.5 py-1 text-xs text-ink-2" @click="emit('preset', preset.value)">
          {{ preset.label }}
        </UiButton>
      </div>
    </UiCard>
  </div>
</template>
