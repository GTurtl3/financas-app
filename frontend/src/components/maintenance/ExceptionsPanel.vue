<script setup>
// Painel "só exceções" (categorização PR4): fila de grupos por impacto €
// com decisão única, execução calibrada com circuit breaker + Desfazer,
// métricas real vs. bruto e backtest local. Só componentes Ui*.
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { statsService } from '../../services/statsService.js';
import { formatCents } from '../../utils/formatters.js';
import {
  UiAlert, UiBadge, UiButton, UiCard, UiEmptyState, UiErrorState,
  UiLoadingState, UiMetricCard, UiModal, UiSelect
} from '../ui/index.js';

const { t } = useI18n();
const props = defineProps({
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['success', 'error', 'refresh']);

// Variables
const loading = ref(true);
const loadError = ref('');
const busy = ref(false);
const exceptions = ref([]);
const totalGroups = ref(0);
const nextCursor = ref(null);
const metrics = ref(null);
const backtest = ref(null);
const breakdown = ref(null);
const pendingRun = ref(null);
const lastRun = ref(null);
const lastResult = ref(null);
const chosen = ref({});
const batchPreview = ref(null);
const batchExcluded = ref(new Set());
const learningPreview = ref(null);
const sensitiveConfirm = ref(false);

const categoryOptions = computed(() => [
  { value: '', label: t('Escolhe a categoria…') },
  ...props.categories.map((c) => ({ value: c.id, label: c.name }))
]);
const pct = (v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`);
const ratioPct = (v) => (v === null || v === undefined ? '—' : pct(Math.round(v * 1000) / 10));

// Main Logic
async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const [exc, met, bt, overview] = await Promise.all([
      automationService.getExceptions(),
      automationService.getAutomationMetrics(),
      automationService.getBacktest(),
      statsService.getOverview({})
    ]);
    exceptions.value = exc.exceptions || [];
    totalGroups.value = exc.total_groups || 0;
    nextCursor.value = exc.next_cursor || null;
    chosen.value = Object.fromEntries(
      exceptions.value.map((g) => [g.group_key, g.suggested_category_id || '']));
    metrics.value = met;
    backtest.value = bt;
    breakdown.value = overview.economic_breakdown || null;
  } catch (error) {
    loadError.value = error.message;
  } finally {
    loading.value = false;
  }
}

async function loadMore() {
  if (!nextCursor.value || busy.value) return;
  busy.value = true;
  try {
    const exc = await automationService.getExceptions(nextCursor.value);
    exceptions.value = [...exceptions.value, ...(exc.exceptions || [])];
    for (const g of exc.exceptions || []) {
      if (!(g.group_key in chosen.value)) chosen.value[g.group_key] = g.suggested_category_id || '';
    }
    nextCursor.value = exc.next_cursor || null;
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function runCalibrated(confirm = false) {
  if (busy.value) return;
  busy.value = true;
  try {
    const result = await automationService.runCalibrated({ confirm });
    lastResult.value = result;
    if (result.status === 'NEEDS_CONFIRMATION') {
      pendingRun.value = result;
    } else {
      pendingRun.value = null;
      lastRun.value = result.run_id ? result : null;
      // Refrescar antes do banner: contagens nunca são as pré-execução.
      await load();
      emit('refresh');
      emit('success', t('Automatizei {0}. Faltam {1} exceções por rever. Podes desfazer.',
        [result.applied || 0, totalGroups.value]));
    }
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function openBatchReview() {
  if (busy.value) return;
  busy.value = true;
  try {
    batchPreview.value = await automationService.batchReview({ confirm: false });
    batchExcluded.value = new Set();
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}
function toggleBatchGroup(key) {
  const next = new Set(batchExcluded.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  batchExcluded.value = next;
}
const batchSelected = computed(() => {
  const groups = (batchPreview.value?.groups || [])
    .filter((g) => !batchExcluded.value.has(g.key));
  return {
    groups: groups.length,
    movements: groups.reduce((n, g) => n + g.count, 0),
    impact: groups.reduce((n, g) => n + g.total_cents, 0)
  };
});
async function confirmBatchReview() {
  if (busy.value || !batchSelected.value.movements) return;
  busy.value = true;
  try {
    const result = await automationService.batchReview({
      confirm: true, exclude_keys: [...batchExcluded.value]
    });
    batchPreview.value = null;
    lastResult.value = null;
    lastRun.value = result.run_id ? result : null;
    await load();
    emit('refresh');
    emit('success', t('Lote aplicado: {0} movimento(s). Podes desfazer.', [result.applied || 0]));
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}

async function undoLastRun() {
  if (!lastRun.value?.run_id || busy.value) return;
  busy.value = true;
  try {
    await automationService.undoAutomationRun(lastRun.value.run_id);
    lastRun.value = null;
    lastResult.value = null;
    await load();
    emit('refresh');
    emit('success', t('Execução desfeita.'));
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function decideGroup(group) {
  const categoryId = chosen.value[group.group_key];
  if (!categoryId || busy.value) return;
  busy.value = true;
  try {
    const result = await automationService.groupDecision({
      group_key: group.group_key,
      category_id: categoryId,
      expected_count: group.count
    });
    await load();
    emit('refresh');
    emit('success', t('Grupo classificado: {0} movimento(s).', [result.applied ?? group.count]));
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function openLearningExport() {
  if (busy.value) return;
  busy.value = true;
  try { learningPreview.value = await automationService.learningExport(); }
  catch (error) { emit('error', error.message); } finally { busy.value = false; }
}
async function openSensitiveExport() {
  if (busy.value || !sensitiveConfirm.value) return;
  busy.value = true;
  try {
    learningPreview.value = await automationService.learningExport(
      { sensitive_full: true, confirm_sensitive: true });
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}
function downloadLearningExport() {
  const blob = new Blob([JSON.stringify(learningPreview.value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = learningPreview.value?.schema?.includes('sensitive') ? 'financas-aprendizagem-SENSIVEL-local.json' : 'financas-aprendizagem-anonimizado.json'; a.click();
  URL.revokeObjectURL(url);
}
onMounted(load);
</script>

<template>
  <section class="space-y-4" :aria-label="t('Só exceções')">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 class="text-base font-bold text-ink">{{ t('Só exceções') }}</h3>
        <p class="text-xs text-muted mt-1">
          {{ t('A automação trata do resto. Aqui decides uma vez por grupo, por ordem de impacto.') }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UiButton variant="ghost" :loading="busy" @click="openLearningExport">
          {{ t('Export aprendizagem anonimizado') }}
        </UiButton>
        <UiButton variant="secondary" :loading="busy" @click="openBatchReview">
          {{ t('Rever lote de sugestões ≥70%') }}
        </UiButton>
        <UiButton variant="primary" :loading="busy" @click="runCalibrated(false)">
          {{ t('Automatizar com motor calibrado') }}
        </UiButton>
      </div>
    </div>

    <UiLoadingState v-if="loading" :label="t('A carregar exceções…')" />
    <UiErrorState v-else-if="loadError" :message="loadError" @retry="load" />
    <template v-else>
      <UiModal :open="Boolean(batchPreview)" :busy="busy" size="lg"
        :title="t('Rever lote de sugestões ≥70%')" @close="batchPreview = null">
        <div v-if="batchPreview" class="space-y-3 text-sm text-ink">
          <p>{{ t('Nada é aplicado sem confirmares. Desmarca os grupos que não queres: {0} grupo(s), {1} movimento(s), {2} de impacto selecionados.',
            [batchSelected.groups, batchSelected.movements, formatCents(batchSelected.impact)]) }}</p>
          <UiEmptyState v-if="!batchPreview.groups.length"
            :title="t('Sem sugestões ≥70% por rever')"
            :description="t('Decide os grupos abaixo ou aceita sugestões no backlog.')" />
          <div v-else class="max-h-[50dvh] space-y-1 overflow-y-auto pr-1">
            <label v-for="g in batchPreview.groups" :key="g.key"
              class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-surface-2">
              <input type="checkbox" class="h-5 w-5 shrink-0"
                :checked="!batchExcluded.has(g.key)" @change="toggleBatchGroup(g.key)" />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-semibold">{{ g.group_key }}</span>
                <span class="block text-xs text-muted">
                  {{ g.category_name }} · {{ g.source === 'ML' ? t('ML local') : t('grupo') }}
                  · {{ t('confiança ≥{0}%', [g.min_confidence]) }}
                </span>
              </span>
              <span class="shrink-0 text-xs text-muted">
                {{ t('{0} movimento(s) · {1}', [g.count, formatCents(g.sign === 'POS' ? g.total_cents : -g.total_cents)]) }}
              </span>
            </label>
          </div>
          <div class="flex flex-wrap justify-end gap-2">
            <UiButton variant="ghost" :disabled="busy" @click="batchPreview = null">
              {{ t('Cancelar') }}
            </UiButton>
            <UiButton variant="primary" :loading="busy"
              :disabled="!batchSelected.movements" @click="confirmBatchReview">
              {{ t('Confirmar e aplicar {0}', [batchSelected.movements]) }}
            </UiButton>
          </div>
        </div>
      </UiModal>
      <UiModal :open="Boolean(learningPreview)" :busy="busy" size="lg"
        :title="t('Export aprendizagem anonimizado')" @close="learningPreview = null">
        <div v-if="learningPreview" class="space-y-3 text-sm text-ink">
          <p>{{ t('Só agregados e padrões com hash. Sem descrições, nomes, datas, contas ou valores exatos.') }}</p>
          <p class="text-xs text-muted">{{ learningPreview.groups?.length || learningPreview.movements?.length || 0 }} {{ t('padrões de grupo') }} · {{ learningPreview.tokens?.length || 0 }} {{ t('tokens frequentes') }}</p>
          <pre class="max-h-[40dvh] overflow-auto rounded-lg bg-surface-2 p-3 text-xs">{{ JSON.stringify(learningPreview, null, 2).slice(0, 4000) }}</pre>
          <label v-if="!learningPreview.schema?.includes('sensitive')" class="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg bg-surface-2 p-3">
            <input v-model="sensitiveConfirm" type="checkbox" class="mt-1 h-5 w-5 shrink-0" />
            <span>{{ t('Export sensível completo (só esta vez): inclui descrições e nomes para aprendizagem local. Nunca commitar nem partilhar. Sem contas, IBAN ou segredos.') }}</span>
          </label>
          <div class="flex flex-wrap justify-end gap-2">
            <UiButton variant="ghost" @click="learningPreview = null">{{ t('Cancelar') }}</UiButton>
            <UiButton v-if="!learningPreview.schema?.includes('sensitive')" variant="secondary"
              :disabled="!sensitiveConfirm" :loading="busy" @click="openSensitiveExport">
              {{ t('Gerar export sensível') }}
            </UiButton>
            <UiButton variant="primary" @click="downloadLearningExport">{{ t('Descarregar JSON') }}</UiButton>
          </div>
        </div>
      </UiModal>
      <UiModal :open="Boolean(pendingRun)" :busy="busy" size="sm"
        :title="t('Automatizar com motor calibrado')" @close="pendingRun = null">
        <div v-if="pendingRun" class="space-y-3 text-sm text-ink">
          <p>
            {{ t('Lote grande: {0} movimentos, {1} de impacto. Confirmas a aplicação?',
              [pendingRun.eligible, formatCents(pendingRun.impact_cents)]) }}
          </p>
          <p class="text-xs text-muted">
            {{ t('Motor calibrado: {0} aplicados de {1} elegíveis. Por rever: {2} abaixo do limiar, {3} ambíguos, {4} valor grande, {5} só ML, {6} bloqueados, {7} sem sugestão.',
              [0, pendingRun.eligible || 0,
               pendingRun.exceptions?.below_threshold || 0, pendingRun.exceptions?.ambiguous || 0,
               pendingRun.exceptions?.large_amount || 0, pendingRun.exceptions?.ml_only || 0,
               pendingRun.exceptions?.locked || 0,
               pendingRun.exceptions?.no_suggestion || 0]) }}
          </p>
          <div class="flex flex-wrap justify-end gap-2">
            <UiButton variant="ghost" :disabled="busy" @click="pendingRun = null">
              {{ t('Cancelar') }}
            </UiButton>
            <UiButton variant="primary" :loading="busy" @click="runCalibrated(true)">
              {{ t('Confirmar e aplicar') }}
            </UiButton>
          </div>
        </div>
      </UiModal>
      <UiAlert v-if="lastResult && lastResult.status !== 'NEEDS_CONFIRMATION'"
        :variant="lastResult.applied ? 'success' : 'warning'">
        <span>
          {{ t('Motor calibrado: {0} aplicados de {1} elegíveis. Por rever: {2} abaixo do limiar, {3} ambíguos, {4} valor grande, {5} só ML, {6} bloqueados, {7} sem sugestão.',
            [lastResult.applied || 0, lastResult.eligible || 0,
             lastResult.exceptions?.below_threshold || 0, lastResult.exceptions?.ambiguous || 0,
             lastResult.exceptions?.large_amount || 0, lastResult.exceptions?.ml_only || 0,
             lastResult.exceptions?.locked || 0,
             lastResult.exceptions?.no_suggestion || 0]) }}
          <template v-if="!lastResult.applied">
            {{ t('Nada foi alterado: decide os grupos abaixo ou aceita sugestões no backlog.') }}
          </template>
        </span>
      </UiAlert>
      <UiAlert v-if="lastRun" variant="success">
        <span>{{ t('Última execução: {0} movimento(s) classificados.', [lastRun.applied || 0]) }}</span>
        <UiButton variant="secondary" :loading="busy" @click="undoLastRun">{{ t('Desfazer') }}</UiButton>
      </UiAlert>

      <div v-if="metrics && breakdown" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <UiMetricCard
          :title="t('Movimentos categorizados')"
          :value="pct(breakdown.categorized_movements_pct)"
          :subtitle="t('{0} de {1} · faltam {2} para 80%', [breakdown.categorized_count, breakdown.total_count, breakdown.movements_to_80_pct])"
          tone="accent"
        />
        <UiMetricCard
          :title="t('Despesas categorizadas')"
          :value="pct(breakdown.categorized_expense_pct)"
          :subtitle="t('Despesas operacionais · capital/cheques separados: {0}', [formatCents(breakdown.capital_like_cents || 0)])"
          tone="accent"
        />
        <UiMetricCard
          :title="t('Por confirmar')"
          :value="formatCents(breakdown.unconfirmed_cents)"
          :subtitle="t('Entradas+saídas sem categoria (valor absoluto, todos os anos) · {0} em {1} movimentos',
            [metrics.uncategorized, metrics.total_transactions])"
          tone="negative"
        />
        <UiMetricCard
          :title="t('Entradas reais vs. brutas')"
          :value="formatCents(breakdown.real_income_cents)"
          :subtitle="t('Brutas: {0} · todos os anos', [formatCents(breakdown.gross_income_cents)])"
          tone="positive"
        />
        <UiMetricCard
          :title="t('Despesas reais vs. brutas')"
          :value="formatCents(breakdown.real_expense_cents)"
          :subtitle="t('Brutas: {0} · líquido real {1}',
            [formatCents(breakdown.gross_expense_cents), formatCents(breakdown.net_cents)])"
          tone="negative"
        />
      </div>

      <UiCard v-if="backtest">
        <h4 class="text-sm font-bold text-ink">{{ t('Backtest local') }}</h4>
        <p v-if="backtest.status === 'INSUFFICIENT_LOCKED_DATA'" class="text-xs text-muted mt-1">
          {{ t('Ainda sem dados confirmados suficientes ({0}/30). Cobertura estimada: {1} sem categoria, {2} opacos.',
            [backtest.locked_count, backtest.dry_run?.uncategorized ?? 0,
             backtest.dry_run?.coverage?.opaque ?? 0]) }}
        </p>
        <p v-else class="text-xs text-muted mt-1">
          {{ t('Precisão {0} · recall {1} · cobertura {2} · falsos positivos {3} (validação temporal 70/30, {4} movimentos de teste).',
            [ratioPct(backtest.precision), ratioPct(backtest.recall), ratioPct(backtest.coverage),
             formatCents(backtest.false_positive_cents), backtest.test_count]) }}
        </p>
      </UiCard>

      <UiEmptyState
        v-if="!exceptions.length"
        :title="t('Sem exceções por rever')"
        :description="t('Tudo o que falta está categorizado ou bloqueado por ti.')"
      />
      <template v-else>
        <p class="text-xs text-muted">
          {{ t('{0} grupo(s) por decidir, maior impacto primeiro.', [totalGroups]) }}
        </p>
        <UiCard v-for="group in exceptions" :key="group.group_key">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-bold text-ink break-words">{{ group.group_key }}</p>
              <p class="text-xs text-muted mt-1">
                {{ t('{0} movimento(s) · {1} no total', [group.count, formatCents(group.total_cents)]) }}
              </p>
            </div>
            <UiBadge v-if="group.confidence" :variant="group.confidence >= 90 ? 'positive' : 'warning'">
              {{ t('Confiança {0}%', [group.confidence]) }}
            </UiBadge>
            <UiBadge v-else variant="neutral">{{ t('Sem sugestão') }}</UiBadge>
          </div>
          <div class="mt-3 flex flex-wrap items-end gap-3">
            <UiSelect
              v-model="chosen[group.group_key]"
              class="flex-1 min-w-[200px]"
              :label="t('Categoria do grupo')"
              :options="categoryOptions"
              :disabled="group.group_key.startsWith('OPACO:')"
            />
            <UiButton
              variant="primary"
              :loading="busy"
              :disabled="!chosen[group.group_key] || group.group_key.startsWith('OPACO:')"
              @click="decideGroup(group)"
            >
              {{ t('Decisão única') }}
            </UiButton>
          </div>
          <p v-if="group.guidance === 'CAPITAL_LIKE'" class="text-xs text-muted mt-2">
            {{ t('Parece capital/cheque bancário, não despesa do dia a dia. Confirma a categoria sugerida ou escolhe outra — nada é aplicado sem a tua decisão.') }}
          </p>
          <p v-else-if="group.guidance === 'LARGE_AMOUNT'" class="text-xs text-muted mt-2">
            {{ t('Valor grande: confirma com calma, nunca em lote às cegas.') }}
          </p>
          <p v-if="group.group_key.startsWith('OPACO:')" class="text-xs text-muted mt-2">
            {{ t('Grupo opaco sem contraparte: revê movimento a movimento, nunca às cegas.') }}
          </p>
        </UiCard>
        <UiButton v-if="nextCursor" variant="secondary" :loading="busy" @click="loadMore">
          {{ t('Carregar mais grupos') }}
        </UiButton>
      </template>
    </template>
  </section>
</template>
