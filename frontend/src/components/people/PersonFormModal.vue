<script setup>
// Imports
import { reactive, ref, watch } from 'vue';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  person: { type: Object, default: null }
});
const emit = defineEmits(['close', 'save']);

// Variables
const errorMessage = ref('');
const form = reactive({
  name: '',
  type: 'PERSON',
  match_keywords: '',
  notes: ''
});

// Helper Methods
function resetForm() {
  errorMessage.value = '';
  if (props.person) {
    form.name = props.person.name;
    form.type = props.person.type || 'PERSON';
    form.match_keywords = props.person.match_keywords || '';
    form.notes = props.person.notes || '';
  } else {
    form.name = '';
    form.type = 'PERSON';
    form.match_keywords = '';
    form.notes = '';
  }
}

// Main Logic
function handleSubmit() {
  errorMessage.value = '';
  if (!form.name.trim()) {
    errorMessage.value = 'O nome é obrigatório.';
    return;
  }

  emit('save', {
    id: props.person?.id || null,
    payload: {
      name: form.name.trim(),
      type: form.type,
      match_keywords: form.match_keywords.trim() || null,
      notes: form.notes.trim() || null
    }
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetForm();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-slate-900">
          {{ person ? 'Editar Perfil' : 'Novo Perfil' }}
        </h2>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <form class="space-y-3" @submit.prevent="handleSubmit">
        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <label class="block text-xs font-medium text-slate-600 mb-1">Nome</label>
            <input
              v-model="form.name"
              type="text"
              required
              placeholder="Ex.: João Borges"
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
            <select v-model="form.type" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="PERSON">Pessoa</option>
              <option value="ENTITY">Entidade</option>
            </select>
          </div>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">
            Palavras-chave nos extratos (separadas por vírgula)
          </label>
          <input
            v-model="form.match_keywords"
            type="text"
            placeholder="Ex.: Joao Borges,MB WAY Joao"
            class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <p class="text-[11px] text-slate-400 mt-1">
            Usadas para detetar automaticamente transferências/MB WAY nos extratos.
          </p>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Notas (opcional)</label>
          <input v-model="form.notes" type="text" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700" @click="emit('close')">
            Cancelar
          </button>
          <button type="submit" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            Guardar
          </button>
        </div>
      </form>
    </div>
  </div>
</template>