<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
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
  if (!window.confirm(t('Eliminar a tag "#{0}"?', [tag.name]))) return;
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
    <form class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-3">
        <label for="tag-name" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Nome da Tag (sem #)') }}</label>
        <input
          id="tag-name"
          v-model="form.name"
          type="text"
          required
          :placeholder="t('Ex.: MBWAY, Fixo, Férias, Reembolsável')"
          class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-[44px]"
        />
      </div>
      <div>
        <label for="tag-color" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Cor') }}</label>
        <input id="tag-color" v-model="form.color" type="color" class="h-[44px] w-full rounded-lg border border-line-strong bg-surface p-1" />
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 min-h-[44px] rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ editingId ? t('Atualizar') : t('Criar Tag') }}
        </button>
        <button v-if="editingId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="resetForm">
{{ t('Cancelar') }} </button>
      </div>
    </form>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <div v-for="tag in tags" :key="tag.id" class="bg-surface rounded-xl border border-line p-3.5 flex items-center justify-between">
        <div class="flex items-center gap-2.5 min-w-0">
          <span
            class="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
            :style="{ backgroundColor: tag.color }"
          >
            <Hash class="w-4 h-4" aria-hidden="true" />
          </span>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-ink truncate">#{{ tag.name }}</p>
            <p class="text-xs text-muted">{{ tag.usage_count || 0 }} {{ t('movimento(s)') }}</p>
          </div>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" :aria-label="t('Editar tag {0}', [tag.name])" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-ink" @click="startEdit(tag)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" :aria-label="t('Eliminar tag {0}', [tag.name])" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-negative" @click="handleDelete(tag)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>