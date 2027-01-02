<script setup>
// Preview verificável: recomendar não cria nem aplica; só os botões
// explícitos confirmam (criar/usar semelhante) ou rejeitam.
import { onMounted, reactive, ref } from 'vue';
import { Lightbulb, Undo2 } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import { formatCents } from '../../utils/formatters.js';
import { UiButton, UiCard } from '../ui/index.js';
import { confirmDialog } from '../../services/confirmDialog.js';

const { t, locale } = useI18n();
const emit = defineEmits(['success', 'error', 'refresh']);
const items = ref([]);
const loading = ref(true);
const busyKey = ref('');
const lastBatch = ref(null);
const drafts = reactive({});

const reasonLabel = (code) => t({
  KNOWN_ENTITY: 'Entidades conhecidas sem categoria adequada',
  RECURRING_SUBSCRIPTION: 'Subscrições recorrentes detetadas',
  RECURRING_SERVICE: 'Serviços recorrentes detetados',
  SALARY_PATTERN: 'Padrão de salário detetado',
  INCOME_PATTERN: 'Padrão de rendimento detetado',
  REFUND_PATTERN: 'Reembolsos/anulações detetados',
  ATM_PATTERN: 'Levantamentos detetados',
  PERSON_TRANSFER: 'Transferências com pessoas detetadas'
}[code] || code);

async function load() {
  loading.value = true;
  try {
    const res = await automationService.getCategoryRecommendations();
    items.value = res.recommendations || [];
    for (const item of items.value) {
      drafts[item.semantic_key] ||= {
        name: locale.value === 'en' ? item.suggested_name_en : item.suggested_name_pt,
        existingId: '', apply: true
      };
    }
  } catch (error) { emit('error', error.message); }
  finally { loading.value = false; }
}

async function confirm(item) {
  const draft = drafts[item.semantic_key];
  if (!await confirmDialog(t('Criar/usar esta categoria e aplicar aos movimentos do preview? Podes desfazer depois.'))) return;
  busyKey.value = item.semantic_key;
  try {
    const res = await automationService.confirmCategoryRecommendation({
      confirm: true, semantic_key: item.semantic_key, name: draft.name,
      existing_category_id: draft.existingId || null,
      apply_transactions: draft.apply, expected_count: item.transaction_count
    });
    lastBatch.value = res.batch_id;
    emit('success', t('Categoria confirmada: {0} movimento(s) aplicados. Podes desfazer.', [res.applied_count]));
    emit('refresh'); await load();
  } catch (error) { emit('error', error.message); }
  finally { busyKey.value = ''; }
}

async function reject(item) {
  if (!await confirmDialog(t('Rejeitar esta categoria recomendada?'))) return;
  busyKey.value = item.semantic_key;
  try {
    await automationService.dismissCategoryRecommendation({ confirm: true, semantic_key: item.semantic_key });
    await load();
  } catch (error) { emit('error', error.message); }
  finally { busyKey.value = ''; }
}

async function undo() {
  try {
    await automationService.undoCleanupAction(lastBatch.value);
    lastBatch.value = null; emit('refresh'); await load();
  } catch (error) { emit('error', error.message); }
}

onMounted(load);
defineExpose({ load });
</script>

<template>
  <!-- Vazio: uma linha colapsável descobrível, sem cartão grande vazio.
       Com itens (ou desfazer pendente) volta o cartão completo. -->
  <details v-if="!loading && !items.length && !lastBatch" class="rise-in rounded-xl border border-line bg-surface px-4 py-2">
    <summary class="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
      <Lightbulb class="h-5 w-5 shrink-0" /> {{ t('Categorias recomendadas') }}
      <span class="min-w-0 truncate font-normal text-muted">· {{ t('Sem categorias recomendadas por verificar.') }}</span>
    </summary>
    <p class="pb-2 text-xs text-muted">{{ t('As já confirmadas ou rejeitadas não voltam. Novas surgem quando houver grupos, entidades ou recorrentes com evidência suficiente.') }}</p>
  </details>
  <UiCard v-else class="rise-in">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="flex items-center gap-2 text-base font-bold text-ink">
          <Lightbulb class="h-5 w-5" /> {{ t('Categorias recomendadas') }}
        </h3>
        <p class="mt-1 max-w-xl text-xs text-muted">
          {{ t('Sugestões inventadas a partir de grupos, entidades e recorrentes. Nada é criado nem aplicado sem a tua verificação.') }}
        </p>
      </div>
      <UiButton v-if="lastBatch" variant="secondary" @click="undo">
        <Undo2 class="h-4 w-4" /> {{ t('Desfazer') }}
      </UiButton>
    </div>
    <p v-if="loading" class="mt-3 text-sm text-muted">{{ t('A carregar…') }}</p>
    <div v-else-if="!items.length" class="mt-4 rounded-xl border border-dashed border-line p-4" role="status">
      <p class="text-sm font-semibold text-ink">{{ t('Sem categorias recomendadas por verificar.') }}</p>
      <p class="mt-1 text-xs text-muted">{{ t('As já confirmadas ou rejeitadas não voltam. Novas surgem quando houver grupos, entidades ou recorrentes com evidência suficiente.') }}</p>
    </div>
    <div v-else class="mt-4 grid gap-3 lg:grid-cols-2">
      <article v-for="item in items" :key="item.semantic_key" class="rounded-xl border border-line p-4">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <strong class="min-w-0 truncate text-ink" :title="item.suggested_name_pt">
            {{ locale === 'en' ? item.suggested_name_en : item.suggested_name_pt }}
          </strong>
          <span class="text-xs text-muted">{{ item.confidence }}%</span>
        </div>
        <p class="mt-1 text-xs text-muted">
          {{ item.reason_codes.map(reasonLabel).join(' · ') }}
        </p>
        <p class="mt-2 text-sm text-ink">
          {{ t('{0} movimento(s) sem categoria (todos os anos) · impacto bruto {1} (valor absoluto) · {2} entidade(s) · {3} recorrente(s)',
            [item.transaction_count, formatCents(item.impact_cents), item.entity_count, item.recurring_count]) }}
        </p>
        <p v-if="item.top_entities.length" class="mt-1 truncate text-xs text-muted"
          :title="item.top_entities.map((e) => `${e.name} (${e.count})`).join(', ')">
          {{ item.top_entities.map((e) => `${e.name} (${e.count})`).join(' · ') }}
        </p>
        <label class="mt-3 block text-xs font-semibold text-ink">
          {{ t('Nome ao confirmar (podes renomear)') }}
          <input v-model="drafts[item.semantic_key].name" maxlength="80"
            class="mt-1 min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink">
        </label>
        <label v-if="item.similar_categories.length" class="mt-3 block text-xs font-semibold text-ink">
          {{ t('Ou usar categoria semelhante existente') }}
          <select v-model="drafts[item.semantic_key].existingId"
            class="mt-1 min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink">
            <option value="">{{ t('Criar nova com o nome acima') }}</option>
            <option v-for="cat in item.similar_categories" :key="cat.id" :value="cat.id">
              {{ cat.name }} ({{ Math.round(cat.score * 100) }}%)
            </option>
          </select>
        </label>
        <label class="mt-3 flex min-h-11 items-center gap-2 text-sm text-ink">
          <input v-model="drafts[item.semantic_key].apply" type="checkbox" class="h-5 w-5">
          {{ t('Aplicar aos movimentos deste preview') }}
        </label>
        <div class="mt-2 flex flex-wrap gap-2">
          <UiButton variant="primary" :loading="busyKey === item.semantic_key" @click="confirm(item)">
            {{ t('Verifiquei: confirmar') }}
          </UiButton>
          <UiButton variant="secondary" :disabled="busyKey === item.semantic_key" @click="reject(item)">
            {{ t('Rejeitar') }}
          </UiButton>
        </div>
      </article>
    </div>
  </UiCard>
</template>
