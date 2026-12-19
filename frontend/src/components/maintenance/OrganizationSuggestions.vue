<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { formatSignedCents, formatDatePt } from '../../utils/formatters.js';

const { t } = useI18n();
const emit = defineEmits(['success', 'error', 'refresh']);

// Variables
const loading = ref(false);
const applying = ref(false);
const suggestions = ref([]);
const duplicates = ref([]);
const recurring = ref([]);
const selected = ref(new Set());
const learn = ref(true);
const lastBatchId = ref(null);
const status = ref('');
const totalSuggestions = ref(0);
const selectableSuggestions = ref(0);

// Helper Methods
function periodicityLabel(value) { return { WEEKLY: t('Semanal'), MONTHLY: t('Mensal'), QUARTERLY: t('Trimestral'), YEARLY: t('Anual') }[value] || value; }
function reasonLabel(reason) {
  return {
    RULE: t('Regra explícita'),
    HISTORY: t('Histórico semelhante'),
    KNOWN_ENTITY: t('Entidade conhecida'),
    PERSON_KEYWORD: t('Perfil detetado'),
    TAG_HISTORY: t('Tag do histórico'),
    MBWAY: 'MB WAY'
  }[reason] || reason;
}

async function load(preserveStatus = false) {
  loading.value = true;
  try {
    const result = await automationService.getSuggestions();
    suggestions.value = result.suggestions || [];
    totalSuggestions.value = result.total_suggestions ?? suggestions.value.length;
    selectableSuggestions.value = result.selectable_suggestions ?? suggestions.value.filter((x) => x.confidence >= 0.8).length;
    duplicates.value = result.duplicates || [];
    recurring.value = result.recurring_candidates || [];
    selected.value = new Set(suggestions.value.filter((s) => s.confidence >= 0.8).map((s) => s.transaction_id));
    if (!preserveStatus) status.value = t('{0} sugestões encontradas.', [totalSuggestions.value]);
  } catch (error) {
    emit('error', error.message);
  } finally {
    loading.value = false;
  }
}

function toggle(id, checked) {
  const next = new Set(selected.value);
  if (checked) next.add(id); else next.delete(id);
  selected.value = next;
}

async function applySelected() {
  const items = suggestions.value.filter((s) => selected.value.has(s.transaction_id));
  if (!items.length) return;
  applying.value = true;
  try {
    const result = await automationService.applySuggestions({ items, learn: learn.value });
    lastBatchId.value = result.batch_id;
    await load(true);
    status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
    emit('success', status.value);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  } finally {
    applying.value = false;
  }
}

async function applyAll() {
  const excluded = suggestions.value.filter((x) => x.confidence >= 0.8 && !selected.value.has(x.transaction_id)).map((x) => x.transaction_id);
  const expected = selectableSuggestions.value - excluded.length;
  if (!window.confirm(t('Aplicar {0} sugestões selecionáveis (confiança ≥ 80%)? Podes desfazer o lote.', [expected]))) return;
  applying.value = true;
  try {
    const result = await automationService.applySuggestions({ apply_all: true, min_confidence: 0.8, excluded_ids: excluded, expected_total: expected, learn: learn.value });
    lastBatchId.value = result.batch_id;
    await load(true);
    status.value = t('{0} sugestões aplicadas. Restam {1}.', [result.applied, totalSuggestions.value]);
    emit('success', status.value); emit('refresh');
  } catch (error) { emit('error', error.message); } finally { applying.value = false; }
}

async function undoLast() {
  if (!lastBatchId.value) return;
  try {
    await automationService.undoBatch(lastBatchId.value);
    lastBatchId.value = null;
    status.value = t('Ação desfeita.');
    await load(true);
    emit('success', status.value);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}

onMounted(() => load());
</script>

<template>
  <section class="card p-5" aria-labelledby="org-suggestions-title">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 id="org-suggestions-title" class="text-base font-bold text-ink">{{ t('Sugestões de organização') }}</h3>
        <p class="mt-1 text-sm text-muted">{{ t('Nada é aplicado sem confirmares, exceto regras explícitas criadas por ti.') }}</p>
      </div>
      <button type="button" class="btn-secondary" :disabled="loading" @click="() => load()">
        {{ loading ? t('A carregar...') : t('Atualizar sugestões') }}
      </button>
    </div>

    <p v-if="status" class="mt-3 text-sm font-medium text-ink" role="status" aria-live="polite">{{ status }}</p>
    <p v-if="totalSuggestions > suggestions.length" class="mt-1 text-sm text-muted">{{ t('A mostrar {0} de {1} sugestões. Aplica este lote para ver as seguintes.', [suggestions.length, totalSuggestions]) }}</p>

    <div v-if="suggestions.length" class="mt-4 space-y-3">
      <div class="flex flex-wrap items-center gap-3">
        <label class="flex min-h-11 items-center gap-2 text-sm text-ink">
          <input v-model="learn" type="checkbox" class="h-5 w-5" />
          {{ t('Aprender como regra para o futuro') }}
        </label>
        <button type="button" class="btn-primary" :disabled="applying || selected.size === 0" @click="applySelected">
          {{ t('Aplicar selecionadas ({0})', [selected.size]) }}
        </button>
        <button v-if="totalSuggestions > suggestions.length" type="button" class="btn-secondary" :disabled="applying" @click="applyAll">{{ t('Aplicar todas as selecionáveis ({0})', [selectableSuggestions]) }}</button>
        <button v-if="lastBatchId" type="button" class="btn-secondary" @click="undoLast">{{ t('Desfazer lote') }}</button>
      </div>

      <ul class="divide-y divide-line" :aria-label="t('Sugestões de organização')">
        <li v-for="s in suggestions" :key="s.transaction_id" class="py-3">
          <label class="flex min-h-11 cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              class="mt-1 h-5 w-5 shrink-0"
              :checked="selected.has(s.transaction_id)"
              :aria-label="t('Selecionar sugestão para {0}', [s.description])"
              @change="toggle(s.transaction_id, $event.target.checked)"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold text-ink">{{ s.description }}</span>
              <span class="block text-xs text-muted">
                {{ formatDatePt(s.date) }} · {{ formatSignedCents(s.amount) }} ·
                {{ t('Confiança {0}%', [Math.round(s.confidence * 100)]) }} ·
                {{ s.reasons.map(reasonLabel).join(', ') }}
              </span>
              <span class="mt-1 block text-sm text-ink-2">
                <template v-if="s.category_name">{{ t('Categoria') }}: <strong>{{ s.category_name }}</strong></template>
                <template v-if="s.person_name"> · {{ t('Perfil') }}: <strong>{{ s.person_name }}</strong></template>
                <template v-if="s.tag_names.length"> · {{ t('Tags') }}: <strong>{{ s.tag_names.join(', ') }}</strong></template>
              </span>
            </span>
          </label>
        </li>
      </ul>
    </div>
    <p v-else-if="!loading" class="mt-4 text-sm text-muted">{{ t('Sem sugestões de organização de momento.') }}</p>

    <div v-if="duplicates.length" class="mt-5">
      <h4 class="text-sm font-bold text-ink">{{ t('Possíveis duplicados ({0})', [duplicates.length]) }}</h4>
      <ul class="mt-2 space-y-1 text-sm text-muted">
        <li v-for="(d, i) in duplicates" :key="i">
          {{ d.description }} · {{ formatSignedCents(d.amount) }} · {{ d.dates.map(formatDatePt).join(' / ') }}
        </li>
      </ul>
    </div>

    <div v-if="recurring.length" class="mt-5">
      <h4 class="text-sm font-bold text-ink">{{ t('Recorrentes e subscrições detetadas ({0})', [recurring.length]) }}</h4>
      <ul class="mt-2 space-y-1 text-sm text-muted">
        <li v-for="r in recurring" :key="r.keyword">
          {{ r.description }} · {{ formatSignedCents(r.amount) }} · {{ periodicityLabel(r.periodicity) }} ·
          {{ r.is_subscription ? t('provável subscrição') : t('provável recorrente') }} ·
          {{ t('Confiança {0}%', [Math.round(r.confidence * 100)]) }}
        </li>
      </ul>
    </div>
  </section>
</template>
