<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { reactive, ref } from 'vue';
import { Pencil, Trash2 } from 'lucide-vue-next';
import { categoryService } from '../../services/categoryService.js';

// Props & Emits
defineProps({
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
}

async function handleDelete(cat) {
  if (!window.confirm(t('Eliminar a categoria "{0}"?', [cat.name]))) return;
  try {
    await categoryService.remove(cat.id);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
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
          <option value="INCOME">{{ t('Receita') }}</option>
          <option value="BOTH">{{ t('Ambos (Misto)') }}</option>
        </select>
      </div>
      <div>
        <label for="categoriessettingstab-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Cor') }}</label>
        <input id="categoriessettingstab-field-3" v-model="form.color" type="color" class="h-10 w-full rounded-lg border border-line-strong bg-surface p-1" />
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ editingId ? t('Atualizar') : t('Adicionar') }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink-2" @click="resetForm">
{{ t('Cancelar') }} </button>
      </div>
    </form>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <div v-for="cat in categories" :key="cat.id" class="bg-surface rounded-xl border border-line p-3.5 flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <span class="w-3.5 h-3.5 rounded-full shrink-0" :style="{ backgroundColor: cat.color }"></span>
          <div>
            <p class="text-sm font-semibold text-ink">{{ cat.name }}</p>
            <p class="text-xs text-muted">
              {{ cat.type === 'EXPENSE' ? t('Despesa') : cat.type === 'INCOME' ? t('Receita') : t('Ambos (Misto)') }}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" :aria-label="t('Editar categoria {0}', [cat.name])" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-ink-2" @click="startEdit(cat)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" :aria-label="t('Eliminar categoria {0}', [cat.name])" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-negative" @click="handleDelete(cat)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>