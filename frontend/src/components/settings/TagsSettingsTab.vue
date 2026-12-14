<script setup>
// Imports
import { reactive, ref } from 'vue';
import { Hash, Pencil, Trash2 } from 'lucide-vue-next';
import { tagService } from '../../services/tagService.js';

// Props & Emits
defineProps({
  tags: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error']);

// Variables
const editingId = ref(null);
const form = reactive({
  name: '',
  color: '#6366F1'
});

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.name = '';
  form.color = '#6366F1';
}

function startEdit(tag) {
  editingId.value = tag.id;
  form.name = tag.name;
  form.color = tag.color || '#6366F1';
}

// Main Logic
async function handleSubmit() {
  try {
    const payload = { name: form.name.trim(), color: form.color };
    if (editingId.value) {
      await tagService.update(editingId.value, payload);
    } else {
      await tagService.create(payload);
    }
    resetForm();
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}

async function handleDelete(tag) {
  if (!window.confirm(`Eliminar a tag "#${tag.name}"?`)) return;
  try {
    await tagService.remove(tag.id);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}
</script>

<template>
  <div class="space-y-5">
    <form class="bg-slate-50 rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-3">
        <label class="block text-xs font-medium text-slate-700 mb-1">Nome da Tag (sem #)</label>
        <input
          v-model="form.name"
          type="text"
          required
          placeholder="Ex.: MBWAY, Fixo, Férias, Reembolsável"
          class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-h-[44px]"
        />
      </div>
      <div>
        <label class="block text-xs font-medium text-slate-700 mb-1">Cor</label>
        <input v-model="form.color" type="color" class="h-[44px] w-full rounded-lg border border-slate-300 bg-white p-1" />
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 min-h-[44px] rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">
          {{ editingId ? 'Atualizar' : 'Criar Tag' }}
        </button>
        <button v-if="editingId" type="button" class="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700" @click="resetForm">
          Cancelar
        </button>
      </div>
    </form>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <div v-for="tag in tags" :key="tag.id" class="bg-white rounded-xl border border-slate-200 p-3.5 flex items-center justify-between">
        <div class="flex items-center gap-2.5 min-w-0">
          <span
            class="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
            :style="{ backgroundColor: tag.color }"
          >
            <Hash class="w-4 h-4" />
          </span>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-slate-900 truncate">#{{ tag.name }}</p>
            <p class="text-xs text-slate-500">{{ tag.usage_count || 0 }} movimento(s)</p>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" class="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900" @click="startEdit(tag)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" class="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 hover:text-rose-600" @click="handleDelete(tag)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>