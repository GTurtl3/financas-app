<script setup>
// Imports
import { ref } from 'vue';
import { CheckSquare, X } from 'lucide-vue-next';

// Props & Emits
defineProps({
  selectedCount: { type: Number, required: true },
  categories: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});
const emit = defineEmits(['apply-category', 'apply-type', 'apply-tag', 'clear']);

// Variables
const bulkCategoryId = ref('');
const bulkType = ref('');
const bulkTagId = ref('');

// Main Logic
function submitCategory() {
  if (bulkCategoryId.value === '') return;
  const parsed = bulkCategoryId.value === 'NULL' ? null : Number(bulkCategoryId.value);
  emit('apply-category', parsed);
  bulkCategoryId.value = '';
}

function submitType() {
  if (!bulkType.value) return;
  emit('apply-type', bulkType.value);
  bulkType.value = '';
}

function submitTag() {
  if (!bulkTagId.value) return;
  emit('apply-tag', Number(bulkTagId.value));
  bulkTagId.value = '';
}

</script>

<template>
  <div
    v-if="selectedCount > 0"
    class="rounded-xl bg-inkbtn text-inkbtn-ink px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm"
  >
    <div class="flex items-center gap-2 text-sm font-medium">
      <CheckSquare class="w-4 h-4 text-primary-bright" />
      <span>{{ selectedCount }} movimento(s) selecionado(s)</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <div class="flex items-center gap-1.5">
        <select
          v-model="bulkCategoryId"
          aria-label="Categoria a aplicar em massa"
          class="rounded-lg border border-line-strong bg-inkbtn-hover px-2.5 py-1.5 text-xs text-inkbtn-ink focus:outline-none"
        >
          <option value="">Escolher categoria...</option>
          <option value="NULL">Sem categoria</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </select>
        <button
          type="button"
          :disabled="bulkCategoryId === ''"
          class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary disabled:opacity-40"
          @click="submitCategory"
        >
          Aplicar Categoria
        </button>
      </div>

      <div class="flex items-center gap-1.5">
        <select
          v-model="bulkType"
          aria-label="Tipo a aplicar em massa"
          class="rounded-lg border border-line-strong bg-inkbtn-hover px-2.5 py-1.5 text-xs text-inkbtn-ink focus:outline-none"
        >
          <option value="">Alterar tipo...</option>
          <option value="EXPENSE">Despesa</option>
          <option value="INCOME">Receita</option>
          <option value="TRANSFER">Transferência</option>
          <option value="REFUND">Reembolso</option>
          <option value="DEBT_SETTLEMENT">Acerto Dívida</option>
        </select>
        <button
          type="button"
          :disabled="!bulkType"
          class="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent disabled:opacity-40"
          @click="submitType"
        >
          Aplicar Tipo
        </button>
      </div>

      <div v-if="tags.length > 0" class="flex items-center gap-1.5">
        <select
          v-model="bulkTagId"
          aria-label="Tag a adicionar em massa"
          class="rounded-lg border border-sidebar-line bg-sidebar-hover px-2.5 py-1.5 text-xs text-sidebar-ink focus:outline-none"
        >
          <option value="">Adicionar tag...</option>
          <option v-for="t in tags" :key="t.id" :value="t.id">#{{ t.name }}</option>
        </select>
        <button
          type="button"
          :disabled="!bulkTagId"
          class="rounded-lg bg-info px-3 py-1.5 text-xs font-semibold text-info-solid-ink hover:opacity-90 disabled:opacity-40"
          @click="submitTag"
        >
          + Tag
        </button>
      </div>

      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs text-sidebar-ink hover:bg-inkbtn-hover"
        @click="emit('clear')"
      >
        <X class="w-3.5 h-3.5" />
        Limpar
      </button>
    </div>
  </div>
</template>