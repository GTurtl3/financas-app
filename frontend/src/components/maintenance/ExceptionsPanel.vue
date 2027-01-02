<script setup>
// Painel "só exceções" (categorização PR4): fila de grupos por impacto €
// com decisão única, execução calibrada com circuit breaker + Desfazer,
// métricas real vs. bruto e backtest local. Só componentes Ui*.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { statsService } from '../../services/statsService.js';
import { formatCents, maskSensitiveText } from '../../utils/formatters.js';
import { useAnimatedNumber } from '../../composables/useAnimatedNumber.ts';
import { guidedThresholdRows } from '../../utils/guidedEstimate.js';
import {
  UiAlert, UiBadge, UiButton, UiCard, UiEmptyState, UiErrorState,
  UiLoadingState, UiMetricCard, UiModal, UiProgressBar, UiSelect
} from '../ui/index.js';

const { t, locale } = useI18n();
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
const technicalOpen = ref(false);
const technicalLoaded = ref(false);
const breakdown = ref(null);
const pendingRun = ref(null);
const lastRun = ref(null);
const lastResult = ref(null);
const chosen = ref({});
const batchPreview = ref(null);
const batchExcluded = ref(new Set());
const suspiciousRules = ref([]);
const selectedRules = ref(new Set());
const lastRulePause = ref(null);
const guided = ref(null);
const currentIndex = ref(0);
const skipped = ref(new Set());
const lastGuidedBatchIds = ref([]);
const similarPreview = ref(null);
const selectedSimilar = ref(new Set());

const categoryOptions = computed(() => [
  { value: '', label: t('Escolhe a categoria…') },
  ...props.categories.map((c) => ({ value: c.id, label: c.name }))
]);
const categorizedPct = computed(() => breakdown.value?.categorized_movements_pct ?? 0);
const guidedRows = computed(() => guidedThresholdRows(guided.value));
const guidedCollapsed = computed(() => guidedRows.value.some((r) => r.pcts.length > 1));
const pctLabel = (row) => row.pcts.join(locale.value === 'en' ? '% and ' : '% e ');
const animatedPct = useAnimatedNumber(categorizedPct);
const pct = (v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`);
const ratioPct = (v) => (v === null || v === undefined ? '—' : pct(Math.round(v * 1000) / 10));

// Main Logic
async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const [excR, overviewR, auditR] = await Promise.allSettled([
      automationService.getExceptions(),
      statsService.getOverview({}),
      automationService.auditRules?.() ?? Promise.resolve({ rules: [] })
    ]);
    if (excR.status === 'rejected') throw excR.reason;
    const exc = excR.value;
    exceptions.value = exc.exceptions || [];
    totalGroups.value = exc.total_groups || 0;
    guided.value = exc.guided || null;
    currentIndex.value = Math.min(currentIndex.value, Math.max(0, exceptions.value.length - 1));
    nextCursor.value = exc.next_cursor || null;
    chosen.value = Object.fromEntries(exceptions.value.map((g) => [
      g.group_key, g.confidence > 0 ? (g.suggested_category_id || '') : ''
    ]));
    suspiciousRules.value = auditR.status === 'fulfilled' ? (auditR.value.rules || []) : [];
    breakdown.value = overviewR.status === 'fulfilled'
      ? (overviewR.value.economic_breakdown || null) : null;
    // Detalhe técnico nunca fica stale após ações/refresh.
    technicalLoaded.value = false;
    if (technicalOpen.value) loadTechnical();
  } catch (error) {
    loadError.value = error.message;
  } finally {
    loading.value = false;
  }
}

// Métricas técnicas e backtest só carregam ao abrir o detalhe (lazy).
async function loadTechnical() {
  if (technicalLoaded.value) return;
  technicalLoaded.value = true;
  const [metR, btR] = await Promise.allSettled([
    automationService.getAutomationMetrics(),
    automationService.getBacktest()
  ]);
  metrics.value = metR.status === 'fulfilled' ? metR.value : null;
  backtest.value = btR.status === 'fulfilled' ? btR.value : null;
}
function onTechnicalToggle(event) {
  technicalOpen.value = event.target.open;
  if (technicalOpen.value) loadTechnical();
}

async function loadMore() {
  if (!nextCursor.value || busy.value) return;
  busy.value = true;
  try {
    const exc = await automationService.getExceptions(nextCursor.value);
    exceptions.value = [...exceptions.value, ...(exc.exceptions || [])];
    for (const g of exc.exceptions || []) {
      if (!(g.group_key in chosen.value)) chosen.value[g.group_key] = g.confidence > 0 ? (g.suggested_category_id || '') : '';
    }
    nextCursor.value = exc.next_cursor || null;
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function runCalibrated(confirm = false) {
  if (busy.value) return null;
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
    return result;
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function openBatchReview() {
  if (busy.value) return 0;
  busy.value = true;
  try {
    const preview = await automationService.batchReview({ confirm: false });
    // Sem grupos não se abre modal vazio: a ação única termina em silêncio.
    batchPreview.value = preview.groups?.length ? preview : null;
    batchExcluded.value = new Set();
    return preview.groups?.length || 0;
  } catch (error) { emit('error', error.message); return 0; } finally { busy.value = false; }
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
      expected_count: group.count, create_rule: false
    });
    lastGuidedBatchIds.value = result.batch_id ? [result.batch_id] : [];
    skipped.value = new Set([...skipped.value].filter((key) => key !== group.group_key));
    await load();
    emit('refresh');
    emit('success', t('Grupo classificado: {0} movimento(s). Podes desfazer.', [result.applied ?? group.count]));
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

function focusGroup(index) {
  currentIndex.value = Math.max(0, Math.min(index, exceptions.value.length - 1));
  document.querySelector(`[data-guided-index="${currentIndex.value}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function skipGroup(index = currentIndex.value) {
  const group = exceptions.value[index];
  if (group) skipped.value = new Set([...skipped.value, group.group_key]);
  focusGroup(index + 1);
}
const similarGroups = (group) => {
  const stop = new Set(['COMPRA', 'PAGAMENTO', 'TRANSFERENCIA', 'DEBITO', 'DIRETO', 'MBWAY']);
  const tokens = new Set(group.group_key.split(/[^A-Z0-9]+/).filter((x) => x.length >= 4 && !stop.has(x)));
  return exceptions.value.filter((other) => other.group_key !== group.group_key
    && !other.group_key.startsWith('OPACO:')
    && ((group.suggested_category_id && other.suggested_category_id === group.suggested_category_id)
      || other.group_key.split(/[^A-Z0-9]+/).some((x) => tokens.has(x))));
};
function openSimilar(group) {
  const categoryId = chosen.value[group.group_key];
  if (!categoryId) return;
  const groups = [group, ...similarGroups(group)];
  similarPreview.value = { categoryId, groups };
  selectedSimilar.value = new Set(groups.map((g) => g.group_key));
}
function toggleSimilar(key) {
  const next = new Set(selectedSimilar.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  selectedSimilar.value = next;
}
const similarSelected = computed(() => {
  const groups = (similarPreview.value?.groups || []).filter((g) => selectedSimilar.value.has(g.group_key));
  return { groups, movements: groups.reduce((n, g) => n + g.count, 0),
    impact: groups.reduce((n, g) => n + (g.impact_cents || g.total_cents || 0), 0) };
});
async function confirmSimilar() {
  if (busy.value || !similarSelected.value.movements) return;
  busy.value = true;
  try {
    const result = await automationService.groupsBulk({ items: similarSelected.value.groups.map((g) => ({
      entity_key: g.group_key, category_id: similarPreview.value.categoryId,
      expected_count: g.count, create_rule: false
    })) });
    lastGuidedBatchIds.value = result.batch_ids || [];
    similarPreview.value = null;
    await load(); emit('refresh');
    emit('success', t('Semelhantes aplicados: {0} movimento(s) em {1} grupo(s). Podes desfazer.',
      [result.applied_movements, result.applied_groups]));
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}
async function undoGuided() {
  if (busy.value || !lastGuidedBatchIds.value.length) return;
  busy.value = true;
  try {
    for (const id of [...lastGuidedBatchIds.value].reverse()) await automationService.undoBatch(id);
    lastGuidedBatchIds.value = [];
    await load(); emit('refresh');
    emit('success', t('Decisão guiada desfeita.'));
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}
function onGuidedKey(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (/INPUT|SELECT|TEXTAREA/.test(event.target?.tagName || '') || event.target?.isContentEditable) return;
  const key = event.key.toLowerCase();
  if (key === 'j') focusGroup(currentIndex.value + 1);
  else if (key === 'k') focusGroup(currentIndex.value - 1);
  else if (key === 's') skipGroup();
  else if (key === 'a' && exceptions.value[currentIndex.value]) decideGroup(exceptions.value[currentIndex.value]);
  else if (key === 'u') undoGuided();
  else return;
  event.preventDefault();
}

function toggleRule(id) {
  const next = new Set(selectedRules.value);
  if (next.has(id)) next.delete(id); else next.add(id);
  selectedRules.value = next;
}
async function pauseRules() {
  if (!selectedRules.value.size || busy.value) return;
  busy.value = true;
  try {
    const result = await automationService.pauseAuditedRules({
      confirm: true, rule_ids: [...selectedRules.value]
    });
    lastRulePause.value = result.batch_id;
    selectedRules.value = new Set();
    await load();
    emit('refresh');
    emit('success', t('{0} regra(s) pausada(s). Podes desfazer.', [result.paused]));
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}
async function undoRulePause() {
  if (!lastRulePause.value || busy.value) return;
  busy.value = true;
  try {
    await automationService.undoCleanupAction(lastRulePause.value);
    lastRulePause.value = null;
    await load();
    emit('success', t('Pausa de regras desfeita.'));
  } catch (error) { emit('error', error.message); } finally { busy.value = false; }
}

onMounted(() => { load(); window.addEventListener('keydown', onGuidedKey); });
onBeforeUnmount(() => window.removeEventListener('keydown', onGuidedKey));
// Ação única de Organizar encadeia motor + preview daqui.
defineExpose({ runCalibrated, openBatchReview, load });
</script>

<template>
  <section class="space-y-4" :aria-label="t('Só exceções')">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 class="text-base font-bold text-ink">{{ t('Só exceções') }}</h3>
        <p class="text-xs text-muted mt-1">
          {{ t('A automação trata do resto. Aqui decides uma vez por grupo: mais movimentos primeiro, impacto € a desempatar.') }}
        </p>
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
                  {{ maskSensitiveText(g.category_name) }} · {{ g.source === 'ML' ? t('ML local') : t('grupo') }}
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

      <UiCard v-if="guided && exceptions.length">
        <h4 class="text-sm font-bold text-ink">{{ t('Caminho guiado para 100%') }}</h4>
        <p class="mt-1 text-xs text-muted">
          {{ t('{0} decisão(ões) restantes para {1} movimento(s) sem categoria nesta fila · impacto bruto {2} (entradas+saídas em valor absoluto, todos os anos; não é saldo nem despesa). As 5 maiores decisões resolvem {3} movimentos; as 10 maiores, {4} movimentos.',
            [guided.decisions_remaining, guided.total_movements, formatCents(guided.impact_cents),
             guided.top_5_movements, guided.top_10_movements]) }}
        </p>
        <p class="mt-1 text-xs text-muted">
          {{ t('Estimativa por grupos ordenados (mais movimentos primeiro). As percentagens são sobre estes {0} movimentos restantes, não sobre todos os movimentos nem sobre a percentagem de movimentos já categorizados. Nada é inventado sem a tua verificação.', [guided.total_movements]) }}
        </p>
        <ul class="mt-2 space-y-1 text-xs text-muted">
          <li v-for="row in guidedRows" :key="row.pcts.join('-')">
            <template v-if="row.covered !== null">
              {{ t('{0} decisão(ões) cobrem {1}% destes movimentos ({2} de {3}; faltam {4} movimentos).',
                [row.decisions, pctLabel(row), row.covered, guided.total_movements, row.remaining]) }}
            </template>
            <template v-else>
              {{ t('{0} decisão(ões) para {1}% destes movimentos.', [row.decisions, pctLabel(row)]) }}
            </template>
          </li>
        </ul>
        <p v-if="guidedCollapsed" class="mt-1 text-xs text-muted">
          {{ t('Dois limiares pedem as mesmas decisões porque o último grupo concentra uma fatia grande dos movimentos restantes (grupos opacos ficam no fim da fila) — não é um erro de contas.') }}
        </p>
        <p class="mt-1 text-xs text-muted">{{ t('Atalhos: J/K navegar · A aplicar grupo atual · S saltar · U desfazer.') }}</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <UiButton variant="secondary" :loading="busy" @click="openBatchReview">{{ t('Rever lote seguro ≥70%') }}</UiButton>
          <UiButton variant="secondary" @click="focusGroup(0)">{{ t('Começar pelo maior grupo') }}</UiButton>
          <UiButton v-if="lastGuidedBatchIds.length" variant="secondary" :loading="busy" @click="undoGuided">{{ t('Desfazer decisão guiada') }}</UiButton>
        </div>
      </UiCard>
      <UiModal :open="Boolean(similarPreview)" :busy="busy" size="lg"
        :title="t('Aplicar a grupos semelhantes')" @close="similarPreview = null">
        <div v-if="similarPreview" class="space-y-3 text-sm text-ink">
          <p>{{ t('Preview: {0} grupo(s), {1} movimento(s), {2} de impacto. Nada é aplicado sem confirmares.',
            [similarSelected.groups.length, similarSelected.movements, formatCents(similarSelected.impact)]) }}</p>
          <label v-for="g in similarPreview.groups" :key="g.group_key"
            class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-surface-2">
            <input type="checkbox" class="h-5 w-5" :checked="selectedSimilar.has(g.group_key)"
              @change="toggleSimilar(g.group_key)">
            <span class="min-w-0 flex-1 truncate font-semibold">{{ g.group_key }}</span>
            <span class="text-xs text-muted">{{ t('{0} movimento(s) · {1}', [g.count, formatCents(g.impact_cents || g.total_cents)]) }}</span>
          </label>
          <div class="flex flex-wrap justify-end gap-2">
            <UiButton variant="ghost" :disabled="busy" @click="similarPreview = null">{{ t('Cancelar') }}</UiButton>
            <UiButton variant="primary" :loading="busy" :disabled="!similarSelected.movements" @click="confirmSimilar">
              {{ t('Confirmar semelhantes') }}
            </UiButton>
          </div>
        </div>
      </UiModal>

      <div v-if="breakdown" class="rise-in space-y-2">
        <div class="flex items-baseline justify-between gap-3">
          <p class="text-sm font-semibold text-ink">{{ t('Movimentos categorizados') }}</p>
          <p class="text-2xl font-bold tabular-nums tracking-tight text-ink">{{ pct(Math.round(animatedPct * 10) / 10) }}</p>
        </div>
        <UiProgressBar :value="categorizedPct" :label="t('Movimentos categorizados')" />
      </div>

      <details class="rounded-xl border border-line bg-surface p-4" @toggle="onTechnicalToggle">
        <summary class="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink">
          {{ t('Detalhe técnico') }}
        </summary>
        <div v-if="technicalOpen" class="mt-4 space-y-4">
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
        </div>
      </details>

      <UiCard v-if="suspiciousRules.length">
        <h4 class="text-sm font-bold text-ink">{{ t('Regras suspeitas para Transferências entre Pessoas') }}</h4>
        <p class="text-xs text-muted mt-1">{{ t('Preview: salário, seguro ou empresa não devia cair em transferências entre pessoas. Pausar não apaga regras nem recategoriza movimentos; podes desfazer.') }}</p>
        <label v-for="rule in suspiciousRules" :key="rule.rule_id" class="mt-2 flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" :checked="selectedRules.has(rule.rule_id)" @change="toggleRule(rule.rule_id)">
          <span class="min-w-0 break-words">{{ rule.keyword }} · {{ t('{0} movimento(s) afetado(s)', [rule.affected_movements]) }}<span v-if="rule.suggested_category_name"> · {{ t('sugestão: {0}', [maskSensitiveText(rule.suggested_category_name)]) }}</span></span>
        </label>
        <UiButton class="mt-3" variant="primary" :loading="busy" :disabled="!selectedRules.size" @click="pauseRules">{{ t('Pausar selecionadas') }}</UiButton>
      </UiCard>
      <UiButton v-if="lastRulePause" variant="secondary" :loading="busy" @click="undoRulePause">{{ t('Desfazer pausa de regras') }}</UiButton>

      <UiEmptyState
        v-if="!exceptions.length"
        :title="t('Sem exceções por rever')"
        :description="t('Tudo o que falta está categorizado ou bloqueado por ti.')"
      />
      <template v-else>
        <p class="text-xs text-muted">
          {{ t('{0} grupo(s) por decidir, mais movimentos primeiro (impacto € desempata).', [totalGroups]) }}
        </p>
        <UiCard v-for="(group, index) in exceptions" :key="group.group_key"
          :data-guided-index="index" tabindex="-1" @click="currentIndex = index"
          :class="index === currentIndex ? 'ring-2 ring-accent-line' : ''">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-bold text-ink break-words">{{ maskSensitiveText(group.group_key) }}</p>
              <p class="privacy-sensitive text-xs text-muted mt-1">
                {{ t('{0} movimento(s) · {1} no total', [group.count, formatCents(group.total_cents)]) }}
                <span v-if="group.agreement_count"> · {{ t('{0} concordam com a sugestão', [group.agreement_count]) }}</span>
              </p>
              <p v-if="group.decision_rank" class="text-xs text-muted">
                {{ t('Decisão {0} · impacto desta decisão: {1} movimento(s) ({2}) · acumulado {3} ({4}%)',
                  [group.decision_rank, group.count, formatCents(group.impact_cents || group.total_cents),
                   group.cumulative_movements, String(group.cumulative_pct).replace('.', ',')]) }}
                <span v-if="skipped.has(group.group_key)"> · {{ t('saltado por agora') }}</span>
              </p>
              <p v-for="sample in group.sample_descriptions || []" :key="sample" class="privacy-sensitive text-xs text-muted break-words">{{ maskSensitiveText(sample) }}</p>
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
            <UiButton variant="secondary" :disabled="busy || !chosen[group.group_key] || group.group_key.startsWith('OPACO:')"
              @click="openSimilar(group)">{{ t('Aplicar a semelhantes') }}</UiButton>
            <UiButton variant="ghost" :disabled="busy" @click="skipGroup(index)">{{ t('Saltar') }}</UiButton>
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
