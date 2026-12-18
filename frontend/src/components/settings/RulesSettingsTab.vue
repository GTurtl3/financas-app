<script setup>
// Imports
import { reactive, ref } from 'vue';
import { Play, Pencil, Trash2 } from 'lucide-vue-next';
import { ruleService } from '../../services/ruleService.js';

// Props & Emits
defineProps({
  rules: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error', 'success']);

// Variables
const editingId = ref(null);
const applying = ref(false);
const form = reactive({
  keyword: '',
  match_type: 'CONTAINS',
  category_id: '',
  auto_type: '',
  account_id: '',
  priority: 10
});

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.keyword = '';
  form.match_type = 'CONTAINS';
  form.category_id = '';
  form.auto_type = '';
  form.account_id = '';
  form.priority = 10;
}

function startEdit(rule) {
  editingId.value = rule.id;
  form.keyword = rule.keyword;
  form.match_type = rule.match_type;
  form.category_id = rule.category_id ?? '';
  form.auto_type = rule.auto_type ?? '';
  form.account_id = rule.account_id ?? '';
  form.priority = rule.priority;
}

// Main Logic
async function handleSubmit() {
  try {
    const payload = {
      keyword: form.keyword.trim(),
      match_type: form.match_type,
      category_id: form.category_id ? Number(form.category_id) : null,
      auto_type: form.auto_type || null,
      account_id: form.account_id ? Number(form.account_id) : null,
      priority: Number(form.priority) || 10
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
    emit('success', `Regras aplicadas: ${res.updated} movimento(s) atualizado(s) de ${res.checked} sem categoria.`);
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
      <p class="text-xs text-muted">
        As regras são avaliadas por prioridade (menor número primeiro) na importação e criação manual.
      </p>
      <button
        type="button"
        :disabled="applying"
        class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3.5 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover disabled:opacity-50"
        @click="handleApplyRetroactively"
      >
        <Play class="w-3.5 h-3.5" />
        {{ applying ? 'A aplicar...' : 'Aplicar Regras a Movimentos Sem Categoria' }}
      </button>
    </div>

    <form class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-2">
        <label for="rulessettingstab-field-1" class="block text-xs font-medium text-ink-2 mb-1">Palavra-chave (Descrição)</label>
        <input id="rulessettingstab-field-1" v-model="form.keyword" type="text" required placeholder="Ex.: CONTINENTE, LIDL, TMP" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
      </div>
      <div>
        <label for="rulessettingstab-field-2" class="block text-xs font-medium text-ink-2 mb-1">Correspondência</label>
        <select id="rulessettingstab-field-2" v-model="form.match_type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="CONTAINS">Contém</option>
          <option value="STARTS_WITH">Começa por</option>
          <option value="EXACT">Exata</option>
        </select>
      </div>
      <div>
        <label for="rulessettingstab-field-3" class="block text-xs font-medium text-ink-2 mb-1">Categoria</label>
        <select id="rulessettingstab-field-3" v-model="form.category_id" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="">(Nenhuma)</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </select>
      </div>
      <div>
        <label for="rulessettingstab-field-4" class="block text-xs font-medium text-ink-2 mb-1">Forçar Tipo (opcional)</label>
        <select id="rulessettingstab-field-4" v-model="form.auto_type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="">Automático</option>
          <option value="EXPENSE">Despesa</option>
          <option value="INCOME">Receita</option>
          <option value="TRANSFER">Transferência</option>
          <option value="REFUND">Reembolso</option>
        </select>
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ editingId ? 'Atualizar' : 'Criar' }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink-2" @click="resetForm">
          Cancelar
        </button>
      </div>
    </form>

    <div class="divide-y divide-line border border-line rounded-xl overflow-hidden bg-surface">
      <div v-if="rules.length === 0" class="p-5 text-sm text-muted text-center">
        Ainda não existem regras configuradas.
      </div>
      <div v-for="rule in rules" :key="rule.id" class="px-4 py-3 flex items-center justify-between gap-4 text-sm">
        <div>
          <p class="font-semibold text-ink">
            "{{ rule.keyword }}"
            <span class="text-xs font-normal text-muted">({{ rule.match_type }})</span>
          </p>
          <p class="text-xs text-muted mt-0.5">
            Categoria: <strong>{{ rule.category_name || 'Nenhuma' }}</strong>
            <span v-if="rule.auto_type"> · Tipo: {{ rule.auto_type }}</span>
            <span v-if="rule.account_name"> · Conta: {{ rule.account_name }}</span>
          </p>
        </div>

        <div class="flex items-center gap-1">
          <button type="button" class="p-1 text-muted hover:text-ink-2" @click="startEdit(rule)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" class="p-1 text-muted hover:text-negative" @click="handleDelete(rule)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>