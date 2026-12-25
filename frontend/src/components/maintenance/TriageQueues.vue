<script setup>
// Triagem em 4 filas limpas (só Ui*): Por Categorizar, Transferências
// por Ligar, Quarentena & Duplicados e Enriquecimento pessoa/tag
// colapsado por defeito. O contador principal exclui enriquecimento.
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { transactionService } from '../../services/transactionService.js';
import { undoWithForce } from '../../services/undoWithForce.js';
import { formatCents, formatSignedCents, formatDatePt } from '../../utils/formatters.js';
import { useBatchSelection } from '../../composables/useBatchSelection.js';
import BalanceReconcilePanel from './BalanceReconcilePanel.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiBatchList from '../ui/UiBatchList.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import UiErrorState from '../ui/UiErrorState.vue';
import UiModal from '../ui/UiModal.vue';
import UiSelect from '../ui/UiSelect.vue';

const { t } = useI18n();
const props = defineProps({
  categories: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['success', 'error', 'refresh', 'navigate']);

const triage = ref(null);
const loading = ref(false);
const busy = ref(false);
const errorMessage = ref('');
const status = ref('');
const lastUndo = ref(null); // { kind: 'organization'|'transfer'|'duplicate', batchId }
const enrichmentOpen = ref(false);
const categoryByGroup = ref({});
const bulkCategoryId = ref('');
const previewGroup = ref(null);
const preview = ref(null);
const previewRule = ref(false);
const previewLoading = ref(false);
const learnRules = ref(false);

const queues = computed(() => triage.value?.queues || null);
const categoryOptions = computed(() => [
  { value: '', label: t('Escolher categoria…') },
  ...props.categories.map((c) => ({ value: String(c.id), label: c.name }))
]);
const groups = computed(() => queues.value?.uncategorized.groups || []);
const pairs = computed(() => queues.value?.transfers.pairs || []);
const duplicates = computed(() => queues.value?.quarantine_duplicates.duplicates || []);
const enrichment = computed(() => queues.value?.enrichment.suggestions || []);
const groupSel = useBatchSelection(() => groups.value, (g) => g.entity_key);
const pairSel = useBatchSelection(() => pairs.value, (p) => `${p.out_transaction.id}:${p.in_transaction.id}`);
const dupSel = useBatchSelection(() => duplicates.value, (d) => d.transaction_ids.join(':'));
const enrichSel = useBatchSelection(() => enrichment.value, (s) => s.transaction_id);
const dupThresholds = computed(() => [0.8, 0.85, 0.95].map((value) => ({
  value, label: `≥ ${Math.round(value * 100)}%`,
  count: duplicates.value.filter((d) => d.confidence >= value).length
})));

async function load(preserveStatus = false) {
  loading.value = true;
  errorMessage.value = '';
  try {
    triage.value = await automationService.getTriage();
    groupSel.clear(); pairSel.clear(); dupSel.clear(); enrichSel.clear();
    if (!preserveStatus) status.value = '';
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function run(action, message) {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = '';
  try {
    const result = await action();
    if (result?.undo) lastUndo.value = result.undo;
    await load(true);
    status.value = typeof message === 'function' ? message(result) : message;
    emit('success', status.value);
    emit('refresh');
  } catch (error) {
    errorMessage.value = error.message;
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}

async function runSafeAutomation() {
  if (!window.confirm(t('Automatizar só movimentos com confiança ≥95%, sem ambiguidade e abaixo de 1 000 €? O resto fica para reveres. Podes desfazer o lote.'))) return;
  await run(async () => {
    const result = await automationService.runSafeAutomation({ learn: learnRules.value });
    return { ...result, undo: result.batch_id ? { kind: 'organization', batchId: result.batch_id } : null };
  }, (r) => t('Automatizei {0}. Faltam {1} exceções por rever. Podes desfazer.', [r.applied, r.remaining_uncategorized]));
}

async function undoLast() {
  if (!lastUndo.value) return;
  const { kind, batchId } = lastUndo.value;
  await run(async () => {
    if (kind === 'organization') {
      await undoWithForce((force) => automationService.undoBatch(batchId, force));
    } else if (kind === 'transfer') {
      await undoWithForce((force) => transactionService.autoLinkUndo(batchId, force));
    } else {
      await automationService.undoDuplicateAction(batchId);
    }
    lastUndo.value = null;
    return {};
  }, t('Ação desfeita.'));
}

// --- Fila 1: classificar grupo (preview Afeta X + regra opt-in) ---
async function openPreview(group) {
  const categoryId = categoryByGroup.value[group.entity_key] || bulkCategoryId.value;
  if (!categoryId) { errorMessage.value = t('Escolhe uma categoria para este grupo.'); return; }
  previewGroup.value = { ...group, category_id: Number(categoryId) };
  previewRule.value = false;
  preview.value = null;
  await refreshPreview();
}
async function refreshPreview() {
  previewLoading.value = true;
  try {
    preview.value = await automationService.previewClassifyGroup({
      entity_key: previewGroup.value.entity_key,
      category_id: previewGroup.value.category_id,
      create_rule: previewRule.value
    });
  } catch (error) {
    errorMessage.value = error.message;
    previewGroup.value = null;
  } finally {
    previewLoading.value = false;
  }
}
async function togglePreviewRule() {
  previewRule.value = !previewRule.value;
  await refreshPreview();
}
async function confirmClassify() {
  const group = previewGroup.value;
  const expected = preview.value?.affects_count;
  previewGroup.value = null;
  await run(async () => {
    const result = await automationService.classifyGroup({
      entity_key: group.entity_key, category_id: group.category_id,
      create_rule: previewRule.value, expected_count: expected
    });
    return { ...result, undo: { kind: 'organization', batchId: result.batch_id } };
  }, (r) => t('{0} movimentos classificados. Podes desfazer.', [r.applied]));
}
async function classifySelectedGroups() {
  const chosen = groupSel.selectedItems.value;
  if (!chosen.length || !bulkCategoryId.value) {
    errorMessage.value = t('Seleciona grupos e uma categoria para aplicar em lote.');
    return;
  }
  const affects = chosen.reduce((sum, g) => sum + g.count, 0);
  if (!window.confirm(t('Classificar {0} grupos ({1} movimentos) sem criar regras? Podes desfazer o último lote.', [chosen.length, affects]))) return;
  await run(async () => {
    let applied = 0;
    let lastBatch = null;
    const failures = [];
    for (const group of chosen) {
      try {
        const result = await automationService.classifyGroup({
          entity_key: group.entity_key, category_id: Number(bulkCategoryId.value),
          create_rule: false, expected_count: group.count
        });
        applied += result.applied;
        lastBatch = result.batch_id;
      } catch (error) {
        failures.push(`${group.entity_key}: ${error.message}`);
      }
    }
    if (failures.length) errorMessage.value = failures.join(' · ');
    return { applied, undo: lastBatch ? { kind: 'organization', batchId: lastBatch } : null };
  }, (r) => t('{0} movimentos classificados em lote. Podes desfazer.', [r.applied]));
}

// --- Fila 2: ligar pares selecionados ---
async function linkSelectedPairs() {
  const chosen = pairSel.selectedItems.value;
  if (!chosen.length) return;
  if (!window.confirm(t('Ligar {0} pares como transferências internas? Podes desfazer.', [chosen.length]))) return;
  await run(async () => {
    const result = await transactionService.autoLinkTransfers(
      chosen.map((p) => [p.out_transaction.id, p.in_transaction.id]));
    return { ...result, undo: result.batch_id ? { kind: 'transfer', batchId: result.batch_id } : null };
  }, (r) => t('{0} pares ligados. Podes desfazer.', [r.linkedPairsCount]));
}

// --- Fila 3: duplicados (quarentena vive no separador Importar) ---
function dupAction(action, message) {
  return run(async () => {
    const result = await action();
    return { ...result, undo: result?.batch_id ? { kind: 'duplicate', batchId: result.batch_id } : null };
  }, message);
}
function keepBothSelected() {
  const chosen = dupSel.selectedItems.value;
  if (!chosen.length) return;
  if (!window.confirm(t('Manter os dois em {0} pares selecionados? Não voltam a aparecer. Podes desfazer o lote.', [chosen.length]))) return;
  dupAction(() => automationService.dismissDuplicates(chosen.map((d) => d.transaction_ids)),
    t('{0} pares mantidos. Podes desfazer.', [chosen.length]));
}
function deleteSelectedDups() {
  const chosen = dupSel.selectedItems.value;
  if (!chosen.length) return;
  if (!window.confirm(t('Apagar {0} duplicados selecionados (mantém o primeiro de cada par)? Podes desfazer o lote.', [chosen.length]))) return;
  dupAction(() => automationService.resolveDuplicates(
    chosen.map((d) => ({ keep_id: d.transaction_ids[0], delete_id: d.transaction_ids[1] }))),
  t('{0} duplicados apagados. Podes desfazer.', [chosen.length]));
}

// --- Fila 4: enriquecimento (opcional, fora do contador principal) ---
async function applyEnrichment() {
  const items = enrichSel.selectedItems.value;
  if (!items.length) return;
  await run(async () => {
    const result = await automationService.applySuggestions({ items, learn: false });
    return { ...result, undo: { kind: 'organization', batchId: result.batch_id } };
  }, (r) => t('{0} sugestões aplicadas. Podes desfazer.', [r.applied]));
}
</script>

<template>
  <div class="space-y-4">
    <UiCard aria-labelledby="triage-title">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="triage-title" class="text-base font-bold text-ink">{{ t('Triagem por organizar') }}</h3>
          <p class="mt-1 text-sm text-muted">
            {{ t('Contador principal: movimentos distintos por categorizar, ligar ou rever duplicados, mais itens em quarentena. Enriquecimento pessoa/tag não entra.') }}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <UiBadge v-if="triage" variant="accent">{{ t('{0} por tratar', [triage.main_action_count]) }}</UiBadge>
          <UiButton :loading="loading" @click="load()">{{ t('Atualizar') }}</UiButton>
          <UiButton v-if="lastUndo" :disabled="busy" @click="undoLast">{{ t('Desfazer') }}</UiButton>
        </div>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <UiButton variant="primary" :loading="busy" @click="runSafeAutomation">{{ t('Automatizar agora') }}</UiButton>
        <UiCheckbox v-model="learnRules">
          <span class="text-sm text-muted">{{ t('Aprender regras futuras (máx. 25, opcional)') }}</span>
        </UiCheckbox>
      </div>
      <p class="mt-2 text-sm text-muted">{{ t('Só confiança ≥95%, sem ambiguidade, sinal compatível e abaixo de 1 000 €. Valores grandes, bloqueados e incertos ficam para ti.') }}</p>
      <p v-if="status" class="mt-3 text-sm font-medium text-ink" role="status" aria-live="polite">{{ status }}</p>
      <UiErrorState v-if="errorMessage" class="mt-3" :message="errorMessage" :retry-label="t('Tentar outra vez')" @retry="load()" />
      <ul v-if="queues" class="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4" :aria-label="t('Filas de triagem')">
        <li class="rounded-xl border border-line p-3">
          <p class="text-sm font-semibold text-ink">{{ t('1 · Por Categorizar') }}</p>
          <p class="mt-1 text-sm text-muted">{{ t('{0} movimentos em {1} grupos · impacto {2}', [queues.uncategorized.count, queues.uncategorized.group_count, formatCents(queues.uncategorized.impact_cents)]) }}</p>
        </li>
        <li class="rounded-xl border border-line p-3">
          <p class="text-sm font-semibold text-ink">{{ t('2 · Transferências por Ligar') }}</p>
          <p class="mt-1 text-sm text-muted">{{ t('{0} pares prováveis + {1} TRF sem par · impacto {2}', [queues.transfers.pair_count, queues.transfers.unpaired_trf_count, formatCents(queues.transfers.impact_cents)]) }}</p>
        </li>
        <li class="rounded-xl border border-line p-3">
          <p class="text-sm font-semibold text-ink">{{ t('3 · Quarentena & Duplicados') }}</p>
          <p class="mt-1 text-sm text-muted">{{ t('{0} em quarentena + {1} pares duplicados · impacto {2}', [queues.quarantine_duplicates.quarantine_pending, queues.quarantine_duplicates.duplicate_pairs, formatCents(queues.quarantine_duplicates.impact_cents)]) }}</p>
        </li>
        <li class="rounded-xl border border-line p-3">
          <p class="text-sm font-semibold text-ink">{{ t('4 · Enriquecimento') }}</p>
          <p class="mt-1 text-sm text-muted">{{ t('{0} sugestões pessoa/tag ({1} só-tag), fora do contador principal', [queues.enrichment.count, queues.enrichment.tag_only_count]) }}</p>
        </li>
      </ul>
    </UiCard>

    <template v-if="queues">
      <!-- Fila 1 -->
      <UiCard aria-labelledby="triage-uncat-title">
        <h4 id="triage-uncat-title" class="text-sm font-bold text-ink">{{ t('Por Categorizar — grupos por impacto') }}</h4>
        <p class="mt-1 text-sm text-muted">{{ t('Classifica um grupo inteiro num clique. Criar regra é opcional e só depois de veres quantos movimentos afeta.') }}</p>
        <div class="mt-3 max-w-xs">
          <UiSelect v-model="bulkCategoryId" :label="t('Categoria para o lote')" :options="categoryOptions" />
        </div>
        <UiBatchList class="mt-3" :items="groups" :key-fn="(g) => g.entity_key"
          :selected="groupSel.selected.value" :busy="busy" :loading="loading"
          :empty-title="t('Nada por categorizar.')"
          :item-label="(g) => t('Selecionar grupo {0}', [g.entity_key])"
          @toggle="groupSel.toggle" @select-all="groupSel.selectAll" @select-none="groupSel.selectNone">
          <template #actions>
            <UiButton variant="primary" :disabled="busy || groupSel.selectedCount.value === 0 || !bulkCategoryId" @click="classifySelectedGroups">
              {{ t('Classificar selecionados') }}
            </UiButton>
          </template>
          <template #item="{ item: group }">
            <span class="block font-semibold text-ink">{{ group.entity_key }}</span>
            <span class="block text-sm text-muted">
              {{ t('{0} movimentos · total {1} · impacto {2} · {3} a {4}', [group.count, formatSignedCents(group.total_cents), formatCents(group.impact_cents), formatDatePt(group.first_date), formatDatePt(group.last_date)]) }}
            </span>
            <span class="block truncate text-xs text-muted">{{ group.sample_description }}</span>
          </template>
          <template #row-actions="{ item: group }">
            <div class="mt-2 flex flex-wrap items-end gap-2 pl-8">
              <div class="min-w-48 flex-1 sm:max-w-xs">
                <UiSelect :model-value="categoryByGroup[group.entity_key] || ''"
                  :label="t('Categoria de {0}', [group.entity_key])" :options="categoryOptions"
                  @update:model-value="categoryByGroup[group.entity_key] = $event" />
              </div>
              <UiButton variant="primary" :disabled="busy" @click="openPreview(group)">
                {{ t('Classificar {0}', [group.count]) }}
              </UiButton>
            </div>
          </template>
        </UiBatchList>
        <p v-if="queues.uncategorized.groups_truncated" class="mt-2 text-sm text-muted">
          {{ t('A mostrar os {0} maiores grupos de {1}. Classifica estes para ver os seguintes.', [groups.length, queues.uncategorized.group_count]) }}
        </p>
      </UiCard>

      <!-- Fila 2 -->
      <UiCard aria-labelledby="triage-transfers-title">
        <h4 id="triage-transfers-title" class="text-sm font-bold text-ink">{{ t('Transferências por Ligar') }}</h4>
        <UiBatchList class="mt-3" :items="pairs" :key-fn="(p) => `${p.out_transaction.id}:${p.in_transaction.id}`"
          :selected="pairSel.selected.value" :busy="busy" :loading="loading"
          :empty-title="t('Sem pares prováveis por ligar.')"
          :item-label="(p) => t('Selecionar par de {0}', [formatCents(p.amount)])"
          @toggle="pairSel.toggle" @select-all="pairSel.selectAll" @select-none="pairSel.selectNone">
          <template #actions>
            <UiButton variant="primary" :disabled="busy || pairSel.selectedCount.value === 0" @click="linkSelectedPairs">
              {{ t('Ligar selecionados ({0})', [pairSel.selectedCount.value]) }}
            </UiButton>
          </template>
          <template #item="{ item: pair }">
            <span class="block font-semibold text-ink">
              {{ formatCents(pair.amount) }}
              <UiBadge variant="info">{{ Math.round(pair.confidence * 100) }}%</UiBadge>
            </span>
            <span class="block text-sm text-muted">
              {{ pair.out_transaction.account_name }} · {{ formatDatePt(pair.out_transaction.date) }} → {{ pair.in_transaction.account_name }} · {{ formatDatePt(pair.in_transaction.date) }}
            </span>
            <span class="block truncate text-xs text-muted">{{ pair.out_transaction.description }} / {{ pair.in_transaction.description }}</span>
          </template>
        </UiBatchList>
        <div class="mt-4">
          <h5 class="text-sm font-semibold text-ink">{{ t('TRF sem par ({0})', [queues.transfers.unpaired_trf_count]) }}</h5>
          <p class="mt-1 text-sm text-muted">{{ t('Sem par simétrico continuam a contar nas entradas/despesas; revê ou categoriza cada um.') }}</p>
          <UiEmptyState v-if="!queues.transfers.unpaired_trf.length" class="mt-2" :title="t('Sem TRF por rever.')" />
          <ul v-else class="mt-2 space-y-2">
            <li v-for="tx in queues.transfers.unpaired_trf" :key="tx.id" class="flex flex-wrap gap-x-3 text-sm">
              <span>{{ formatDatePt(tx.date) }}</span>
              <strong class="text-ink">{{ formatSignedCents(tx.amount) }}</strong>
              <span class="min-w-0 flex-1 truncate text-muted">{{ tx.description }}</span>
              <UiBadge>{{ tx.account_name }}</UiBadge>
            </li>
          </ul>
        </div>
      </UiCard>

      <!-- Fila 3 -->
      <UiCard aria-labelledby="triage-quarantine-title">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 id="triage-quarantine-title" class="text-sm font-bold text-ink">{{ t('Quarentena & Duplicados') }}</h4>
            <p class="mt-1 text-sm text-muted">{{ t('{0} itens em quarentena de importação por decidir.', [queues.quarantine_duplicates.quarantine_pending]) }}</p>
          </div>
          <UiButton :disabled="queues.quarantine_duplicates.quarantine_pending === 0" @click="emit('navigate', 'IMPORT')">
            {{ t('Rever quarentena') }}
          </UiButton>
        </div>
        <UiBatchList class="mt-3" :items="duplicates" :key-fn="(d) => d.transaction_ids.join(':')"
          :selected="dupSel.selected.value" :busy="busy" :loading="loading" :thresholds="dupThresholds"
          :empty-title="t('Sem duplicados prováveis.')"
          :item-label="(d) => t('Selecionar duplicado {0}', [d.description])"
          @toggle="dupSel.toggle" @select-all="dupSel.selectAll" @select-none="dupSel.selectNone"
          @select-threshold="(value) => dupSel.selectWhere((d) => d.confidence >= value)">
          <template #actions>
            <UiButton :disabled="busy || dupSel.selectedCount.value === 0" @click="keepBothSelected">{{ t('Manter ambos') }}</UiButton>
            <UiButton variant="danger" :disabled="busy || dupSel.selectedCount.value === 0" @click="deleteSelectedDups">{{ t('Apagar duplicados') }}</UiButton>
          </template>
          <template #item="{ item: dup }">
            <span class="block font-semibold text-ink">
              {{ formatSignedCents(dup.amount) }}
              <UiBadge variant="warning">{{ Math.round(dup.confidence * 100) }}%</UiBadge>
            </span>
            <span class="block truncate text-sm text-muted">{{ dup.description }}</span>
            <span class="block text-xs text-muted">{{ dup.dates.map((d) => formatDatePt(d)).join(' · ') }}</span>
          </template>
        </UiBatchList>
      </UiCard>

      <!-- Fila 4 -->
      <UiCard aria-labelledby="triage-enrichment-title">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 id="triage-enrichment-title" class="text-sm font-bold text-ink">{{ t('Enriquecimento pessoa/tag (opcional)') }}</h4>
            <p class="mt-1 text-sm text-muted">
              {{ t('{0} sugestões: {1} de pessoa, {2} só-tag. Não contam para o contador principal.', [queues.enrichment.count, queues.enrichment.person_count, queues.enrichment.tag_only_count]) }}
            </p>
          </div>
          <UiButton :aria-expanded="enrichmentOpen" @click="enrichmentOpen = !enrichmentOpen">
            {{ enrichmentOpen ? t('Esconder') : t('Mostrar') }}
          </UiButton>
        </div>
        <UiBatchList v-if="enrichmentOpen" class="mt-3" :items="enrichment" :key-fn="(s) => s.transaction_id"
          :selected="enrichSel.selected.value" :busy="busy" :loading="loading"
          :empty-title="t('Sem sugestões de enriquecimento.')"
          :item-label="(s) => t('Selecionar sugestão para {0}', [s.description])"
          @toggle="enrichSel.toggle" @select-all="enrichSel.selectAll" @select-none="enrichSel.selectNone">
          <template #actions>
            <UiButton variant="primary" :disabled="busy || enrichSel.selectedCount.value === 0" @click="applyEnrichment">
              {{ t('Aplicar selecionadas ({0})', [enrichSel.selectedCount.value]) }}
            </UiButton>
          </template>
          <template #item="{ item: s }">
            <span class="block truncate font-semibold text-ink">{{ s.description }}</span>
            <span class="block text-sm text-muted">
              {{ formatDatePt(s.date) }} · {{ formatSignedCents(s.amount) }}
              <template v-if="s.person_name"> · {{ s.person_name }}</template>
              <template v-if="s.tag_names?.length"> · {{ s.tag_names.join(', ') }}</template>
            </span>
            <UiBadge :variant="s.enrichment_kind === 'person' ? 'info' : 'neutral'">
              {{ s.enrichment_kind === 'person' ? t('Pessoa') : t('Só tag') }}
            </UiBadge>
          </template>
        </UiBatchList>
      </UiCard>

      <BalanceReconcilePanel :accounts="accounts" @refresh="emit('refresh')" @error="emit('error', $event)" @success="emit('success', $event)" />
    </template>

    <!-- Preview de classificação -->
    <UiModal :open="Boolean(previewGroup)" :title="t('Classificar grupo')" @close="previewGroup = null">
      <div v-if="previewGroup" class="space-y-3 text-sm">
        <p class="font-semibold text-ink">{{ previewGroup.entity_key }}</p>
        <p v-if="previewLoading" role="status">{{ t('A calcular impacto…') }}</p>
        <template v-else-if="preview">
          <p>{{ t('Afeta {0} movimentos · total {1} · impacto {2}.', [preview.affects_count, formatSignedCents(preview.total_cents), formatCents(preview.impact_cents)]) }}</p>
          <p v-if="preview.incompatible_count" class="text-negative" role="alert">
            {{ t('{0} movimentos têm sinal incompatível com esta categoria.', [preview.incompatible_count]) }}
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <UiButton :aria-pressed="previewRule" :variant="previewRule ? 'primary' : 'secondary'" @click="togglePreviewRule">
              {{ previewRule ? t('Regra futura: sim') : t('Criar regra para o futuro (opcional)') }}
            </UiButton>
            <span v-if="previewRule && preview.rule_preview" class="text-muted">
              {{ preview.rule_preview.existing_rule
                ? t('Atualiza a regra existente "{0}".', [preview.rule_preview.keyword])
                : t('Cria a regra "{0}".', [preview.rule_preview.keyword]) }}
              {{ t('Apanharia hoje mais {0} movimentos sem categoria.', [preview.rule_preview.matching_uncategorized_outside_group]) }}
            </span>
          </div>
          <p class="text-muted">{{ t('Podes desfazer tudo de uma vez depois de aplicar.') }}</p>
        </template>
      </div>
      <template #footer>
        <UiButton @click="previewGroup = null">{{ t('Cancelar') }}</UiButton>
        <UiButton variant="primary" :disabled="busy || previewLoading || !preview || preview.incompatible_count > 0" @click="confirmClassify">
          {{ preview ? t('Classificar {0} movimentos', [preview.affects_count]) : t('Classificar') }}
        </UiButton>
      </template>
    </UiModal>
  </div>
</template>
