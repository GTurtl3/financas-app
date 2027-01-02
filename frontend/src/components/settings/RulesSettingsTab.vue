<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { reactive, ref } from 'vue';
import { Play, Pencil, Trash2 } from 'lucide-vue-next';
import { ruleService } from '../../services/ruleService.js';
import { backendText } from '../../utils/backendText.js';
import { useActionBusy } from '../../composables/useActionBusy.js';
import { useListControls } from '../../composables/useListControls.js';
import ListControls from '../layout/ListControls.vue';
import { maskSensitiveText } from '../../utils/formatters.js';
import { confirmDanger, confirmDialog } from '../../services/confirmDialog.js';

// Props & Emits
const props = defineProps({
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

const { isBusy, run: runBusy } = useActionBusy();
const ruleSortOptions = [
  { value: 'priority', label: 'Prioridade', get: (r) => r.priority },
  { value: 'keyword', label: 'Palavra-chave', get: (r) => r.keyword },
  { value: 'category', label: 'Categoria', get: (r) => r.category_name || '' }
];
const { query: ruleQuery, sortValue: ruleSort, sortDir: ruleSortDir, page: rulePage, visibleRows: visibleRules, totalFiltered: ruleTotal, totalPages: rulePages, toggleSortDir: toggleRuleSortDir } =
  useListControls(() => props.rules, { searchText: (r) => `${r.keyword} ${r.category_name || ''} ${r.person_name || ''}`, sortOptions: ruleSortOptions, pageSize: 20, defaultSort: 'priority' });
function matchTypeLabel(value) {
  return { CONTAINS: t('Contém'), STARTS_WITH: t('Começa por'), EXACT: t('Exata') }[value] || backendText(value);
}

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
  const priority = Number(form.priority);
  if (!Number.isInteger(priority) || priority < 0) {
    emit('error', t('Prioridade inválida: usa um inteiro ≥ 0 (0 é válido e é avaliado primeiro).'));
    return;
  }
  await runBusy('rule-save', async () => {
  try {
    const payload = {
      keyword: form.keyword.trim(),
      match_type: form.match_type,
      category_id: form.category_id ? Number(form.category_id) : null,
      person_id: form.person_id ? Number(form.person_id) : null,
      auto_type: form.auto_type || null,
      account_id: form.account_id ? Number(form.account_id) : null,
      priority,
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
  });
}

async function handleDelete(rule) {
  if (!await confirmDanger(t('Eliminar a regra "{0}"?', [rule.keyword]))) return;
  await runBusy(`rule-delete:${rule.id}`, async () => {
    try {
      await ruleService.remove(rule.id);
      if (editingId.value === rule.id) resetForm();
      emit('refresh');
    } catch (error) {
      emit('error', error.message);
    }
  });
}

async function handleApplyRetroactively() {
  if (applying.value) return;
  // O rótulo/confirmação dizem os efeitos: categoriza, associa perfis/tipos e adiciona tags.
  if (!await confirmDialog(t('Aplicar todas as regras aos movimentos existentes? Isto pode categorizar movimentos sem categoria, associar perfis, mudar tipos e adicionar tags onde a palavra-chave corresponder.'))) return;
  applying.value = true;
  try {
    const res = await ruleService.applyRetroactively();
    emit('success', t('Regras aplicadas: {0} movimento(s) atualizado(s) e {1} tag(s) adicionada(s).', [res.updated, res.tagsAdded || 0]));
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
{{ t('As regras são avaliadas por prioridade (menor número primeiro) na importação e criação manual.') }} </p>
      <button
        type="button"
        :disabled="applying"
        class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3.5 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
        @click="handleApplyRetroactively"
      >
        <Play class="w-3.5 h-3.5" />
        {{ applying ? t('A aplicar…') : t('Aplicar regras (categorizar, perfis, tipos e tags)') }}
      </button>
    </div>

    <form class="bg-surface-2 rounded-xl border border-line p-4 space-y-3" @submit.prevent="handleSubmit">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div class="lg:col-span-2">
          <label for="rule-keyword" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Palavra-chave (Descrição)') }}</label>
          <input id="rule-keyword" v-model="form.keyword" type="text" required :placeholder="t('Ex.: TRF. MB WAY, CONTINENTE')" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-[44px]" />
        </div>
        <div>
          <label for="rule-match-type" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Correspondência') }}</label>
          <select id="rule-match-type" v-model="form.match_type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-[44px]">
            <option value="CONTAINS">{{ t('Contém') }}</option>
            <option value="STARTS_WITH">{{ t('Começa por') }}</option>
            <option value="EXACT">{{ t('Exata') }}</option>
          </select>
        </div>
        <div>
          <label for="rule-category" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Categoria') }}</label>
          <select id="rule-category" v-model="form.category_id" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-[44px]">
            <option value="">{{ t('(Nenhuma)') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>
        <div>
          <label for="rule-person" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Perfil (Opcional)') }}</label>
          <select id="rule-person" v-model="form.person_id" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-[44px]">
            <option value="">{{ t('(Nenhum)') }}</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div>
          <label for="rule-priority" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Prioridade (0 primeiro)') }}</label>
          <input id="rule-priority" v-model.number="form.priority" type="number" min="0" step="1" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-11" />
        </div>
        <div>
          <label for="rule-auto-type" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tipo (Opcional)') }}</label>
          <select id="rule-auto-type" v-model="form.auto_type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm min-h-[44px]">
            <option value="">{{ t('Automático') }}</option>
            <option value="EXPENSE">{{ t('Despesa') }}</option>
            <option value="INCOME">{{ t('Entrada') }}</option>
            <option value="TRANSFER">{{ t('Transferência') }}</option>
            <option value="REFUND">{{ t('Reembolso') }}</option>
          </select>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs font-medium text-muted mr-1">{{ t('Tags:') }}</span>
          <button
            v-for="tag in tags"
            :key="tag.id"
            type="button"
            :aria-pressed="form.tag_ids.includes(tag.id)"
            class="min-h-11 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors"
            :class="form.tag_ids.includes(tag.id)
              ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
              : 'bg-surface text-ink-2 border-line-strong hover:bg-surface-2'"
            @click="toggleTagId(tag.id)"
          >
            #{{ tag.name }}
          </button>
          <span v-if="tags.length === 0" class="text-xs text-faint">{{ t('Cria tags primeiro na aba Tags.') }}</span>
        </div>

        <div class="flex gap-2 shrink-0">
          <button v-if="editingId" type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink-2" @click="resetForm">
{{ t('Cancelar') }} </button>
          <button type="submit" :disabled="isBusy('rule-save')" class="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
            {{ isBusy('rule-save') ? t('A guardar…') : editingId ? t('Atualizar regra') : t('Criar regra') }}
          </button>
        </div>
      </div>
    </form>

    <ListControls
      v-if="rules.length"
      v-model:query="ruleQuery" v-model:sort-value="ruleSort" v-model:page="rulePage"
      :sort-dir="ruleSortDir" :sort-options="ruleSortOptions" :total="ruleTotal" :total-pages="rulePages"
      :search-label="t('Pesquisar regras')" @toggle-sort-dir="toggleRuleSortDir"
    />
    <div class="divide-y divide-line border border-line rounded-xl overflow-hidden bg-surface">
      <div v-if="rules.length === 0" class="p-5 text-sm text-muted text-center">
{{ t('Ainda não existem regras configuradas.') }} </div>
      <div v-for="rule in visibleRules" :key="rule.id" class="px-4 py-3 flex items-center justify-between gap-4 text-sm">
        <div class="space-y-1">
          <p class="font-semibold text-ink">
            "{{ rule.keyword }}"
            <span class="text-xs font-normal text-muted">({{ matchTypeLabel(rule.match_type) }} · {{ t('prioridade {0}', [rule.priority]) }})</span>
          </p>
          <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span v-if="rule.category_name">{{ t('Categoria:') }} <strong>{{ maskSensitiveText(rule.category_name) }}</strong></span>
            <span v-if="rule.person_name">{{ t('· Perfil:') }} <strong>{{ rule.person_name }}</strong></span>
            <span v-if="rule.auto_type">{{ t('· Tipo:') }} {{ backendText(rule.auto_type) }}</span>
            <span
              v-for="t in (rule.tags || [])"
              :key="t.id"
              class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-surface-2 text-ink-2 border border-line"
            >
              <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: t.color }" aria-hidden="true"></span>
              #{{ t.name }}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-1">
          <button type="button" :aria-label="t('Editar regra {0}', [rule.keyword])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-ink-2" @click="startEdit(rule)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" :disabled="isBusy(`rule-delete:${rule.id}`)" :aria-label="t('Eliminar regra {0}', [rule.keyword])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="handleDelete(rule)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>