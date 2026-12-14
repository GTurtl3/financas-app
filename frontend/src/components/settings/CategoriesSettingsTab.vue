<script setup>
// Imports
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
  if (!window.confirm(`Eliminar a categoria "${cat.name}"?`)) return;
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
    <form class="bg-slate-50 rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-2">
        <label class="block text-xs font-medium text-slate-600 mb-1">Nome da Categoria</label>
        <input v-model="form.name" type="text" required placeholder="Ex.: Educação" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
      </div>
      <div>
        <label class="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
        <select v-model="form.type" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          <option value="EXPENSE">Despesa</option>
          <option value="INCOME">Receita</option>
          <option value="BOTH">Ambos (Misto)</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-medium text-slate-600 mb-1">Cor</label>
        <input v-model="form.color" type="color" class="h-10 w-full rounded-lg border border-slate-300 bg-white p-1" />
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">
          {{ editingId ? 'Atualizar' : 'Adicionar' }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-600" @click="resetForm">
          Cancelar
        </button>
      </div>
    </form>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <div v-for="cat in categories" :key="cat.id" class="bg-white rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <span class="w-3.5 h-3.5 rounded-full shrink-0" :style="{ backgroundColor: cat.color }"></span>
          <div>
            <p class="text-sm font-semibold text-slate-900">{{ cat.name }}</p>
            <p class="text-[11px] text-slate-500">
              {{ cat.type === 'EXPENSE' ? 'Despesa' : cat.type === 'INCOME' ? 'Receita' : 'Ambos (Misto)' }}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" class="p-1 text-slate-400 hover:text-slate-700" @click="startEdit(cat)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" class="p-1 text-slate-400 hover:text-rose-600" @click="handleDelete(cat)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>