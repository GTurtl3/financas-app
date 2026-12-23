<script setup>
// Barra de ações em lote de Movimentos (Ui* do design system).
// Imports
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { CheckSquare, History, Trash2, X } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { lastChoiceId, recentChoiceIds, rememberChoice } from '../../composables/useRecentChoices.js';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

// Props & Emits
const props = defineProps({
  selectedCount: { type: Number, required: true },
  categories: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false }
});
const emit = defineEmits(['apply-category', 'apply-type', 'apply-tag', 'delete-selected', 'clear']);

// Variables
const bulkCategoryId = ref('');
const bulkType = ref('');
const bulkTagId = ref('');
const categorySelect = ref(null);
const typeSelect = ref(null);
const tagSelect = ref(null);
const memoryVersion = ref(0);
const typeOptions = computed(() => [
  { value: '', label: t('Alterar tipo...') },
  { value: 'EXPENSE', label: t('Despesa') },
  { value: 'INCOME', label: t('Entrada') },
  { value: 'TRANSFER', label: t('Transferência') },
  { value: 'REFUND', label: t('Reembolso') },
  { value: 'DEBT_SETTLEMENT', label: t('Acerto Dívida') }
]);

// Computed
const recentCategories = computed(() => {
  void memoryVersion.value;
  const byId = new Map(props.categories.map((cat) => [String(cat.id), cat]));
  return recentChoiceIds('category').map((id) => byId.get(id)).filter(Boolean).slice(0, 3);
});
const lastCategory = computed(() => {
  void memoryVersion.value;
  return props.categories.find((cat) => String(cat.id) === lastChoiceId('category')) || null;
});
const nothingChosen = computed(() => bulkCategoryId.value === '' && !bulkType.value && !bulkTagId.value);

// Helper Methods
function remember(kind, value) {
  rememberChoice(kind, value);
  memoryVersion.value += 1;
}
function useLastCategory() {
  if (lastCategory.value) bulkCategoryId.value = String(lastCategory.value.id);
}
function onShortcut(event) {
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  // Sem atalhos com modal aberto ou a escrever num campo.
  if (document.querySelector('[aria-modal="true"]')) return;
  const targetEl = event.target;
  if (targetEl instanceof HTMLElement && (targetEl.matches('input, textarea') || targetEl.isContentEditable)) return;
  const key = event.key.toLowerCase();
  const target = key === 'c' ? categorySelect.value : key === 't' ? typeSelect.value : key === 'g' ? tagSelect.value : null;
  if (!target) return;
  event.preventDefault();
  target.focus();
}

// Main Logic
// A escolha só limpa após sucesso: o pai limpa a seleção quando a ação
// conclui (selectedCount -> 0). Se falhar, escolha e seleção ficam para retry.
watch(() => props.selectedCount, (count) => {
  if (count === 0) { bulkCategoryId.value = ''; bulkType.value = ''; bulkTagId.value = ''; }
});
function submitCategory() {
  if (props.busy || bulkCategoryId.value === '') return;
  const parsed = bulkCategoryId.value === 'NULL' ? null : Number(bulkCategoryId.value);
  if (parsed !== null) remember('category', parsed);
  emit('apply-category', parsed);
}
function submitType() {
  if (props.busy || !bulkType.value) return;
  remember('type', bulkType.value);
  emit('apply-type', bulkType.value);
}
function submitTag() {
  if (props.busy || !bulkTagId.value) return;
  remember('tag', bulkTagId.value);
  emit('apply-tag', Number(bulkTagId.value));
}

// Lifecycle
onMounted(() => window.addEventListener('keydown', onShortcut));
onUnmounted(() => window.removeEventListener('keydown', onShortcut));
</script>

<template>
  <UiCard v-if="selectedCount > 0" as="section" :padded="false"
    :aria-label="t('Ações em lote')" class="px-4 py-3 text-ink">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="flex items-center gap-2 text-sm font-semibold" role="status">
        <CheckSquare class="h-5 w-5 text-primary-bright" aria-hidden="true" />
        {{ selectedCount }} {{ t('movimento(s) selecionado(s)') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UiButton variant="danger" class="gap-1 px-3" :disabled="busy" @click="emit('delete-selected')">
          <Trash2 class="h-4 w-4" aria-hidden="true" /> {{ t('Eliminar selecionados') }} ({{ selectedCount }})
        </UiButton>
        <UiButton class="gap-1 px-3 font-medium" @click="emit('clear')">
          <X class="h-4 w-4" aria-hidden="true" /> {{ t('Limpar seleção') }}
        </UiButton>
      </div>
    </div>

    <p v-if="nothingChosen" class="mt-2 text-sm" role="status">
      {{ t('Escolhe primeiro uma categoria, tipo ou tag. O botão Aplicar fica disponível a seguir.') }}
    </p>

    <div v-if="recentCategories.length" class="mt-3 flex flex-wrap items-center gap-2">
      <span class="inline-flex items-center gap-1 text-sm font-medium"><History class="h-4 w-4" aria-hidden="true" />{{ t('Categorias frequentes') }}:</span>
      <UiButton v-for="cat in recentCategories" :key="cat.id" class="rounded-full px-3 font-medium"
        :aria-pressed="String(bulkCategoryId) === String(cat.id)"
        @click="bulkCategoryId = String(cat.id)">{{ cat.name }}</UiButton>
      <UiButton v-if="lastCategory" variant="ghost" class="rounded-full px-2 underline underline-offset-4"
        @click="useLastCategory">
        {{ t('Usar última categoria') }}: {{ lastCategory.name }}
      </UiButton>
    </div>

    <div class="mt-3 grid gap-3 md:grid-cols-3">
      <div>
        <label for="bulk-category" class="mb-1 flex items-center justify-between text-sm font-semibold">{{ t('Categoria') }}</label>
        <div class="flex gap-2">
          <UiSelect id="bulk-category" ref="categorySelect" v-model="bulkCategoryId" class="min-w-0 flex-1">
            <option value="">{{ t('Escolher categoria...') }}</option>
            <option value="NULL">{{ t('Sem categoria') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </UiSelect>
          <UiButton variant="primary" class="px-3" :disabled="busy || bulkCategoryId === ''"
            :aria-describedby="bulkCategoryId === '' ? 'bulk-help' : undefined"
            @click="submitCategory">{{ t('Aplicar Categoria') }}</UiButton>
        </div>
      </div>

      <div>
        <label for="bulk-type" class="mb-1 flex items-center justify-between text-sm font-semibold">{{ t('Tipo') }}</label>
        <div class="flex gap-2">
          <UiSelect id="bulk-type" ref="typeSelect" v-model="bulkType" class="min-w-0 flex-1"
            :options="typeOptions" />
          <UiButton class="bg-accent px-3 text-accent-ink hover:bg-accent-hover"
            :disabled="busy || !bulkType" :aria-describedby="!bulkType ? 'bulk-help' : undefined"
            @click="submitType">{{ t('Aplicar Tipo') }}</UiButton>
        </div>
      </div>

      <div v-if="tags.length > 0">
        <label for="bulk-tag" class="mb-1 flex items-center justify-between text-sm font-semibold">Tag</label>
        <div class="flex gap-2">
          <UiSelect id="bulk-tag" ref="tagSelect" v-model="bulkTagId" class="min-w-0 flex-1">
            <option value="">{{ t('Adicionar tag...') }}</option>
            <option v-for="tag in tags" :key="tag.id" :value="tag.id">#{{ tag.name }}</option>
          </UiSelect>
          <UiButton class="bg-info px-3 text-info-solid-ink hover:opacity-90"
            :disabled="busy || !bulkTagId" :aria-describedby="!bulkTagId ? 'bulk-help' : undefined"
            @click="submitTag">{{ t('+ Tag') }}</UiButton>
        </div>
      </div>
    </div>
    <p id="bulk-help" class="sr-only">{{ t('Escolhe primeiro uma categoria, tipo ou tag. O botão Aplicar fica disponível a seguir.') }}</p>
  </UiCard>
</template>
