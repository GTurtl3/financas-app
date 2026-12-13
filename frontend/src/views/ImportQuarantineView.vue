<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { importService } from '../services/importService.js';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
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
async function handleUpload({ accountId, file }) {
  uploading.value = true;
  errorMessage.value = '';
  try {
    lastSummary.value = await importService.uploadStatement(accountId, file);
    await loadQuarantine();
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
  const label = action === 'IGNORE' ? 'ignorar todos como duplicados' : 'importar todos os pendentes';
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

// Lifecycle
onMounted(async () => {
  const [accList, catList] = await Promise.all([
    accountService.getAll(),
    categoryService.getAll()
  ]);
  accounts.value = accList;
  categories.value = catList;
  await loadQuarantine();
});
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-slate-900">Importação & Quarentena</h1>
      <p class="text-sm text-slate-500">Carrega extratos bancários e revê possíveis movimentos duplicados</p>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <StatementUploadCard
      :accounts="accounts"
      :uploading="uploading"
      :last-summary="lastSummary"
      @upload="handleUpload"
    />

    <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div class="flex items-center gap-3">
          <h2 class="text-lg font-semibold text-slate-900">
            Quarentena ({{ quarantineItems.length }})
          </h2>

          <select
            v-model="selectedAccountFilter"
            class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            @change="loadQuarantine"
          >
            <option value="">Todas as contas</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
          </select>
        </div>

        <div v-if="quarantineItems.length > 0" class="flex items-center gap-2">
          <button
            type="button"
            class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            @click="handleBulkAction('IGNORE')"
          >
            Ignorar Todos
          </button>
          <button
            type="button"
            class="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            @click="handleBulkAction('IMPORT')"
          >
            Importar Todos
          </button>
        </div>
      </div>

      <div v-if="loadingQuarantine" class="text-sm text-slate-500">A carregar quarentena...</div>

      <div
        v-else-if="quarantineItems.length === 0"
        class="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500"
      >
        Sem movimentos pendentes em quarentena. Tudo limpo!
      </div>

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