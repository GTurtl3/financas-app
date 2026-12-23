<script setup>
// Barra de filtros de Movimentos (Ui* do design system).
import { computed, onUnmounted } from 'vue';
import { useI18n } from '../../i18n/index.js';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();
// Props & Emits
const props = defineProps({
  filters: { type: Object, required: true },
  accounts: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});
const emit = defineEmits(['apply', 'reset']);
// Anos desde 1990 (histórico antigo importado também é filtrável).
const years = Array.from({ length: new Date().getFullYear() - 1989 }, (_, i) => new Date().getFullYear() - i);
const typeOptions = computed(() => [
  { value: '', label: t('Todos os tipos') },
  { value: 'EXPENSE', label: t('Despesa') },
  { value: 'INCOME', label: t('Entrada') },
  { value: 'TRANSFER', label: t('Transferência') },
  { value: 'REFUND', label: t('Reembolso') },
  { value: 'DEBT_SETTLEMENT', label: t('Acerto Dívida') }
]);

// Helper Methods
const dateError = computed(() =>
  props.filters.startDate && props.filters.endDate && props.filters.startDate > props.filters.endDate
    ? t('A data de início é posterior à data de fim.')
    : ''
);
let searchTimer = null;
function triggerApply() {
  if (dateError.value) return; // intervalo inválido nunca é aplicado em silêncio
  emit('apply');
}
// Pesquisa automática com debounce (como os outros filtros), Enter imediato.
function onSearchInput() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(triggerApply, 350);
}
function onYearChange() {
  // Ano e datas são alternativas: escolher ano limpa as datas (visível).
  if (props.filters.year) { props.filters.startDate = ''; props.filters.endDate = ''; }
  triggerApply();
}
function onDateChange() {
  if (props.filters.startDate || props.filters.endDate) props.filters.year = '';
  triggerApply();
}
onUnmounted(() => clearTimeout(searchTimer));
</script>

<template>
  <UiCard :padded="false" class="space-y-3 p-4">
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
      <UiInput v-model="props.filters.search" class="lg:col-span-2" type="search"
        :aria-label="t('Pesquisar descrição')" :placeholder="t('Pesquisar descrição...')"
        @input="onSearchInput" @keyup.enter="triggerApply" />
      <UiSelect v-model="props.filters.accountId" :aria-label="t('Filtrar por conta')" @change="triggerApply">
        <option value="">{{ t('Todas as contas') }}</option>
        <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
      </UiSelect>
      <UiSelect v-model="props.filters.categoryId" :aria-label="t('Filtrar por categoria')" @change="triggerApply">
        <option value="">{{ t('Todas as categorias') }}</option>
        <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
      </UiSelect>
      <UiSelect v-model="props.filters.type" :aria-label="t('Filtrar por tipo')"
        :options="typeOptions" @change="triggerApply" />
      <div class="flex gap-2">
        <UiButton variant="dark" class="flex-1 font-medium" @click="triggerApply">{{ t('Filtrar') }}</UiButton>
        <UiButton @click="emit('reset')">{{ t('Limpar') }}</UiButton>
      </div>
    </div>

    <details>
      <summary class="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink">{{ t('Mais filtros') }}</summary>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
        <UiSelect v-model="props.filters.personId" :aria-label="t('Filtrar por perfil')" @change="triggerApply">
          <option value="">{{ t('Todos os perfis') }}</option>
          <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
        </UiSelect>
        <UiSelect v-model="props.filters.tagId" :aria-label="t('Filtrar por tag')" @change="triggerApply">
          <option value="">{{ t('Todas as tags') }}</option>
          <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
        </UiSelect>
        <UiSelect v-model="props.filters.year" :aria-label="t('Filtrar por ano')" @change="onYearChange">
          <option value="">{{ t('Todos os anos') }}</option>
          <option v-for="year in years" :key="year" :value="year">{{ year }}</option>
        </UiSelect>
        <div class="flex items-center gap-2">
          <span class="text-xs text-muted shrink-0" aria-hidden="true">{{ t('De:') }}</span>
          <UiInput v-model="props.filters.startDate" class="flex-1" type="date"
            :aria-label="t('Data inicial')" input-class="px-2.5 py-1 text-xs" @change="onDateChange" />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-muted shrink-0" aria-hidden="true">{{ t('Até:') }}</span>
          <UiInput v-model="props.filters.endDate" class="flex-1" type="date"
            :aria-label="t('Data final')" input-class="px-2.5 py-1 text-xs" @change="onDateChange" />
        </div>
      </div>
      <div class="flex items-center pt-1">
        <UiCheckbox v-model="props.filters.uncategorized" class="text-xs font-semibold text-ink-2"
          @change="triggerApply">{{ t('Apenas sem categoria') }}</UiCheckbox>
      </div>
    </details>
    <p v-if="dateError" role="alert" class="text-sm font-medium text-negative">{{ dateError }}</p>
    <p v-else-if="props.filters.year" class="text-xs text-muted">{{ t('Filtro por ano {0} ativo (datas limpas). Escolher datas limpa o ano.', [props.filters.year]) }}</p>
  </UiCard>
</template>
