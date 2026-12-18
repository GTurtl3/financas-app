<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { onMounted, ref } from 'vue';
import { importService } from '../services/importService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import StatementUploadCard from '../components/imports/StatementUploadCard.vue';
import QuarantineItemCard from '../components/imports/QuarantineItemCard.vue';

// Variables
const accounts = ref([]);
const categories = ref([]);
const quarantineItems = ref([]);
const selectedAccountFilter = ref('');
const uploading = ref(false);
const loadingQuarantine = ref(false);
const lastSummary = ref(null);
const errorMessage = ref('');
const ruleSuggestions = ref([]);

// Helper Methods
function notifySidebarUpdate() {
  window.dispatchEvent(new Event('quarantine-updated'));
}

async function loadQuarantine() {
  loadingQuarantine.value = true;
  try {
    const accountId = selectedAccountFilter.value ? Number(selectedAccountFilter.value) : null;
    quarantineItems.value = await importService.getQuarantine(accountId);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loadingQuarantine.value = false;
  }
}

// Main Logic
async function handleUpload({ accountId, file, files, options }) {
  uploading.value = true;
  errorMessage.value = '';
  try {
    lastSummary.value = files?.length
      ? await importService.uploadBatch(accountId, files, options || {})
      : await importService.uploadStatement(accountId, file, options || {});
    await loadQuarantine();
    ruleSuggestions.value = await importService.getRuleSuggestions().catch(() => []);
    notifySidebarUpdate();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    uploading.value = false;
  }
}

async function handleResolveItem({ id, action, category_id, type }) {
  errorMessage.value = '';
  try {
    await importService.resolveItem(id, { action, category_id, type });
    await loadQuarantine();
    notifySidebarUpdate();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function handleBulkAction(action) {
  if (quarantineItems.value.length === 0) return;
  const label = action === 'IGNORE' ? t('ignorar todos como duplicados') : t('importar todos os pendentes');
  if (!window.confirm(`Confirmas ${label} (${quarantineItems.value.length} itens)?`)) return;

  try {
    const ids = quarantineItems.value.map((item) => item.id);
    await importService.bulkResolve(ids, action);
    await loadQuarantine();
    notifySidebarUpdate();
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function acceptSuggestion(suggestion) {
  if (!suggestion.suggested_category_id) return;
  try {
    await ruleService.create({
      keyword: suggestion.keyword,
      category_id: suggestion.suggested_category_id,
      type: 'EXPENSE'
    });
    ruleSuggestions.value = ruleSuggestions.value.filter((s) => s.keyword !== suggestion.keyword);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

// Lifecycle
onMounted(async () => {
  const [accList, catList] = await Promise.all([
    accountService.getAll(),
    categoryService.getAll()
  ]);
  accounts.value = accList;
  categories.value = catList;
  await loadQuarantine();
  ruleSuggestions.value = await importService.getRuleSuggestions().catch(() => []);
});
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">{{ t('Importação & Quarentena') }}</h1>
      <p class="text-sm text-muted">{{ t('Carrega extratos bancários e revê possíveis movimentos duplicados') }}</p>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">
      {{ errorMessage }}
    </div>

    <StatementUploadCard
      :accounts="accounts"
      :uploading="uploading"
      :last-summary="lastSummary"
      @upload="handleUpload"
    />

    <section v-if="ruleSuggestions.length" class="rounded-xl border border-line bg-surface p-4" aria-labelledby="sugestoes-regras">
      <h2 id="sugestoes-regras" class="text-lg font-semibold text-ink">{{ t('Sugestões de regras') }}</h2>
      <p class="text-sm text-muted">{{ t('Padrões repetidos sem categoria. Nada é aplicado sem confirmares.') }}</p>
      <ul class="mt-3 space-y-2">
        <li v-for="suggestion in ruleSuggestions" :key="suggestion.keyword" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
          <span class="text-sm text-ink">
            <strong>{{ suggestion.keyword }}</strong> — {{ suggestion.count }} movimentos
            <span v-if="suggestion.suggested_category_name" class="text-muted">{{ t('· categoria sugerida:') }} {{ suggestion.suggested_category_name }}</span>
          </span>
          <button
            v-if="suggestion.suggested_category_id"
            type="button"
            class="min-h-10 rounded-lg bg-inkbtn px-3 py-1.5 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
            @click="acceptSuggestion(suggestion)"
          >
{{ t('Criar regra') }} </button>
        </li>
      </ul>
    </section>

    <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div class="flex items-center gap-3">
          <h2 class="text-lg font-semibold text-ink">
{{ t('Quarentena (') }}{{ quarantineItems.length }})
          </h2>

          <select
            v-model="selectedAccountFilter"
            class="rounded-lg border border-line-strong bg-surface px-2.5 py-1 text-xs"
            @change="loadQuarantine"
          >
            <option value="">{{ t('Todas as contas') }}</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>

        <div v-if="quarantineItems.length > 0" class="flex items-center gap-2">
          <button
            type="button"
            class="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2"
            @click="handleBulkAction('IGNORE')"
          >
{{ t('Ignorar Todos') }} </button>
          <button
            type="button"
            class="rounded-lg bg-inkbtn px-3 py-1.5 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
            @click="handleBulkAction('IMPORT')"
          >
{{ t('Importar Todos') }} </button>
        </div>
      </div>

      <div v-if="loadingQuarantine" class="text-sm text-muted">{{ t('A carregar quarentena...') }}</div>

      <div
        v-else-if="quarantineItems.length === 0"
        class="bg-surface rounded-xl border border-line p-8 text-center text-sm text-muted"
      >
{{ t('Sem movimentos pendentes em quarentena. Tudo limpo!') }} </div>

      <div v-else class="space-y-3">
        <QuarantineItemCard
          v-for="item in quarantineItems"
          :key="item.id"
          :item="item"
          :categories="categories"
          @resolve="handleResolveItem"
        />
      </div>
    </div>
  </div>
</template>