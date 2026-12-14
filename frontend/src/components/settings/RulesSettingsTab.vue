<script setup>
// Imports
import { reactive, ref } from 'vue';
import { Play, Pencil, Trash2 } from 'lucide-vue-next';
import { ruleService } from '../../services/ruleService.js';

// Props & Emits
defineProps({
  rules: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error', 'success']);

// Variables
const editingId = ref(null);
const applying = ref(false);
const form = reactive({
  keyword: '',
  match_type: 'CONTAINS',
  category_id: '',
  person_id: '',
  auto_type: '',
  account_id: '',
  priority: 10,
  tag_ids: []
});

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.keyword = '';
  form.match_type = 'CONTAINS';
  form.category_id = '';
  form.person_id = '';
  form.auto_type = '';
  form.account_id = '';
  form.priority = 10;
  form.tag_ids = [];
}

function startEdit(rule) {
  editingId.value = rule.id;
  form.keyword = rule.keyword;
  form.match_type = rule.match_type;
  form.category_id = rule.category_id ?? '';
  form.person_id = rule.person_id ?? '';
  form.auto_type = rule.auto_type ?? '';
  form.account_id = rule.account_id ?? '';
  form.priority = rule.priority;
  form.tag_ids = (rule.tags || []).map((t) => t.id);
}

function toggleTagId(tagId) {
  if (form.tag_ids.includes(tagId)) {
    form.tag_ids = form.tag_ids.filter((id) => id !== tagId);
  } else {
    form.tag_ids = [...form.tag_ids, tagId];
  }
}

// Main Logic
async function handleSubmit() {
  try {
    const payload = {
      keyword: form.keyword.trim(),
      match_type: form.match_type,
      category_id: form.category_id ? Number(form.category_id) : null,
      person_id: form.person_id ? Number(form.person_id) : null,
      auto_type: form.auto_type || null,
      account_id: form.account_id ? Number(form.account_id) : null,
      priority: Number(form.priority) || 10,
      tag_ids: form.tag_ids
    };

    if (editingId.value) {
      await ruleService.update(editingId.value, payload);
    } else {
      await ruleService.create(payload);
    }
    resetForm();
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}

async function handleDelete(rule) {
  if (!window.confirm(`Eliminar a regra "${rule.keyword}"?`)) return;
  try {
    await ruleService.remove(rule.id);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}

async function handleApplyRetroactively() {
  applying.value = true;
  try {
    const res = await ruleService.applyRetroactively();
    emit('success', `Regras 2.0 aplicadas: ${res.updated} movimento(s) atualizado(s) e ${res.tagsAdded || 0} tag(s) adicionada(s).`);
  } catch (error) {
    emit('error', error.message);
  } finally {
    applying.value = false;
  }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <p class="text-xs text-slate-500">
        As regras são avaliadas por prioridade (menor número primeiro) na importação e criação manual.
      </p>
      <button
        type="button"
        :disabled="applying"
        class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        @click="handleApplyRetroactively"
      >
        <Play class="w-3.5 h-3.5" />
        {{ applying ? 'A aplicar...' : 'Aplicar Regras a Movimentos Sem Categoria' }}
      </button>
    </div>

    <form class="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3" @submit.prevent="handleSubmit">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div class="lg:col-span-2">
          <label class="block text-xs font-medium text-slate-700 mb-1">Palavra-chave (Descrição)</label>
          <input v-model="form.keyword" type="text" required placeholder="Ex.: TRF. MB WAY, CONTINENTE" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]" />
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1">Correspondência</label>
          <select v-model="form.match_type" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]">
            <option value="CONTAINS">Contém</option>
            <option value="STARTS_WITH">Começa por</option>
            <option value="EXACT">Exata</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1">Categoria</label>
          <select v-model="form.category_id" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]">
            <option value="">(Nenhuma)</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1">Perfil (Opcional)</label>
          <select v-model="form.person_id" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]">
            <option value="">(Nenhum)</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-700 mb-1">Tipo (Opcional)</label>
          <select v-model="form.auto_type" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm min-h-[42px]">
            <option value="">Automático</option>
            <option value="EXPENSE">Despesa</option>
            <option value="INCOME">Receita</option>
            <option value="TRANSFER">Transferência</option>
            <option value="REFUND">Reembolso</option>
          </select>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs font-medium text-slate-600 mr-1">Tags:</span>
          <button
            v-for="tag in tags"
            :key="tag.id"
            type="button"
            class="px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors"
            :class="form.tag_ids.includes(tag.id)
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'"
            @click="toggleTagId(tag.id)"
          >
            #{{ tag.name }}
          </button>
          <span v-if="tags.length === 0" class="text-xs text-slate-400">Cria tags primeiro na aba Tags.</span>
        </div>

        <div class="flex gap-2 shrink-0">
          <button v-if="editingId" type="button" class="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700" @click="resetForm">
            Cancelar
          </button>
          <button type="submit" class="min-h-[40px] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            {{ editingId ? 'Atualizar Regra' : 'Criar Regra 2.0' }}
          </button>
        </div>
      </div>
    </form>

    <div class="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
      <div v-if="rules.length === 0" class="p-5 text-sm text-slate-500 text-center">
        Ainda não existem regras configuradas.
      </div>
      <div v-for="rule in rules" :key="rule.id" class="px-4 py-3 flex items-center justify-between gap-4 text-sm">
        <div class="space-y-1">
          <p class="font-semibold text-slate-900">
            "{{ rule.keyword }}"
            <span class="text-xs font-normal text-slate-500">({{ rule.match_type }})</span>
          </p>
          <div class="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span v-if="rule.category_name">Categoria: <strong>{{ rule.category_name }}</strong></span>
            <span v-if="rule.person_name">· Perfil: <strong>{{ rule.person_name }}</strong></span>
            <span v-if="rule.auto_type">· Tipo: {{ rule.auto_type }}</span>
            <span
              v-for="t in (rule.tags || [])"
              :key="t.id"
              class="px-2 py-0.5 rounded-full text-[11px] font-semibold text-white"
              :style="{ backgroundColor: t.color }"
            >
              #{{ t.name }}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-1">
          <button type="button" class="p-1 text-slate-400 hover:text-slate-700" @click="startEdit(rule)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" class="p-1 text-slate-400 hover:text-rose-600" @click="handleDelete(rule)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>