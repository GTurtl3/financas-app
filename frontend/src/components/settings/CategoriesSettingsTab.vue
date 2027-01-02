<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { reactive, ref } from 'vue';
import { Pencil, Trash2 } from 'lucide-vue-next';
import { categoryService } from '../../services/categoryService.js';
import { useActionBusy } from '../../composables/useActionBusy.js';
import { useListControls } from '../../composables/useListControls.js';
import ListControls from '../layout/ListControls.vue';
import { maskSensitiveText } from '../../utils/formatters.js';
import { confirmDanger } from '../../services/confirmDialog.js';

// Props & Emits
const props = defineProps({
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error']);

// Variables
const editingId = ref(null);
const form = reactive({
  name: '',
  type: 'EXPENSE',
  color: '#10B981'
});

const { isBusy, run: runBusy } = useActionBusy();
const categorySortOptions = [
  { value: 'name', label: 'Nome', get: (c) => c.name },
  { value: 'type', label: 'Tipo', get: (c) => c.type }
];
const { query: catQuery, sortValue: catSort, sortDir: catSortDir, page: catPage, visibleRows: visibleCategories, totalFiltered: catTotal, totalPages: catPages, toggleSortDir: toggleCatSortDir } =
  useListControls(() => props.categories, { searchText: (c) => c.name, sortOptions: categorySortOptions, pageSize: 30 });

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.name = '';
  form.type = 'EXPENSE';
  form.color = '#10B981';
}

function startEdit(cat) {
  editingId.value = cat.id;
  form.name = cat.name;
  form.type = cat.type;
  form.color = cat.color || '#64748B';
}

// Main Logic
async function handleSubmit() {
  await runBusy('category-save', async () => {
  try {
    const payload = {
      name: form.name.trim(),
      type: form.type,
      color: form.color
    };
    if (editingId.value) {
      await categoryService.update(editingId.value, payload);
    } else {
      await categoryService.create(payload);
    }
    resetForm();
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
  });
}

async function handleDelete(cat) {
  if (!await confirmDanger(t('Eliminar a categoria "{0}"?', [cat.name]))) return;
  await runBusy(`category-delete:${cat.id}`, async () => {
    try {
      await categoryService.remove(cat.id);
      if (editingId.value === cat.id) resetForm();
      emit('refresh');
    } catch (error) {
      emit('error', error.message);
    }
  });
}
</script>

<template>
  <div class="space-y-5">
    <form class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-2">
        <label for="categoriessettingstab-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Nome da Categoria') }}</label>
        <input id="categoriessettingstab-field-1" v-model="form.name" type="text" required :placeholder="t('Ex.: Educação')" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
      </div>
      <div>
        <label for="categoriessettingstab-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tipo') }}</label>
        <select id="categoriessettingstab-field-2" v-model="form.type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="EXPENSE">{{ t('Despesa') }}</option>
          <option value="INCOME">{{ t('Entrada') }}</option>
          <option value="BOTH">{{ t('Ambos (Misto)') }}</option>
        </select>
      </div>
      <div>
        <label for="categoriessettingstab-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Cor') }}</label>
        <input id="categoriessettingstab-field-3" v-model="form.color" type="color" class="h-11 w-full rounded-lg border border-line-strong bg-surface p-1" />
      </div>
      <div class="flex gap-2">
        <button type="submit" :disabled="isBusy('category-save')" class="flex-1 min-h-11 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ isBusy('category-save') ? t('A guardar…') : editingId ? t('Atualizar') : t('Adicionar') }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink-2" @click="resetForm">
{{ t('Cancelar') }} </button>
      </div>
    </form>

    <ListControls
      v-if="categories.length"
      v-model:query="catQuery" v-model:sort-value="catSort" v-model:page="catPage"
      :sort-dir="catSortDir" :sort-options="categorySortOptions" :total="catTotal" :total-pages="catPages"
      :search-label="t('Pesquisar categorias')" @toggle-sort-dir="toggleCatSortDir"
    />
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <div v-for="cat in visibleCategories" :key="cat.id" class="bg-surface rounded-xl border border-line p-3.5 flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <span class="w-3.5 h-3.5 rounded-full shrink-0" :style="{ backgroundColor: cat.color }"></span>
          <div>
            <p class="text-sm font-semibold text-ink">{{ maskSensitiveText(cat.name) }}</p>
            <p class="text-xs text-muted">
              {{ cat.type === 'EXPENSE' ? t('Despesa') : cat.type === 'INCOME' ? t('Entrada') : t('Ambos (Misto)') }}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" :aria-label="t('Editar categoria {0}', [maskSensitiveText(cat.name)])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-ink-2" @click="startEdit(cat)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" :disabled="isBusy(`category-delete:${cat.id}`)" :aria-label="t('Eliminar categoria {0}', [maskSensitiveText(cat.name)])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="handleDelete(cat)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>