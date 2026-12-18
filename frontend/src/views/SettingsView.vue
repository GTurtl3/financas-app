<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import AccountsSettingsTab from '../components/settings/AccountsSettingsTab.vue';
import CategoriesSettingsTab from '../components/settings/CategoriesSettingsTab.vue';
import RulesSettingsTab from '../components/settings/RulesSettingsTab.vue';
import { Download, ShieldCheck } from 'lucide-vue-next';
import { backupService } from '../services/backupService.js';

// Variables
const activeTab = ref('RULES');
const accounts = ref([]);
const categories = ref([]);
const rules = ref([]);
const errorMessage = ref('');
const successMessage = ref('');
const downloadingBackup = ref(false);
const backupPassphrase = ref('');

// Helper Methods
function showSuccess(msg) {
  errorMessage.value = '';
  successMessage.value = msg;
  setTimeout(() => { successMessage.value = ''; }, 5000);
}

function showError(msg) {
  successMessage.value = '';
  errorMessage.value = msg;
}

// Main Logic
async function handleDownloadBackup() {
  downloadingBackup.value = true;
  try {
    const filename = await backupService.downloadSqliteBackup(backupPassphrase.value);
    backupPassphrase.value = '';
    showSuccess(`Backup "${filename}" descarregado com sucesso.`);
  } catch (error) {
    showError(error.message);
  } finally {
    downloadingBackup.value = false;
  }
}

async function loadAllData() {
  try {
    const [accList, catList, ruleList] = await Promise.all([
      accountService.getAll(),
      categoryService.getAll(),
      ruleService.getAll()
    ]);
    accounts.value = accList;
    categories.value = catList;
    rules.value = ruleList;
  } catch (error) {
    showError(error.message);
  }
}

// Lifecycle
onMounted(loadAllData);
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-slate-900">Configurações</h1>
      <p class="text-sm text-slate-500">Gere contas, categorias e regras de auto-categorização</p>
    </div>

    <div class="border-b border-slate-200 flex gap-6 text-sm font-medium">
      <button
        type="button"
        class="pb-3 border-b-2 transition-colors"
        :class="activeTab === 'RULES' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-900'"
        @click="activeTab = 'RULES'"
      >
        Regras Automáticas ({{ rules.length }})
      </button>
      <button
        type="button"
        class="pb-3 border-b-2 transition-colors"
        :class="activeTab === 'CATEGORIES' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-900'"
        @click="activeTab = 'CATEGORIES'"
      >
        Categorias ({{ categories.length }})
      </button>
      <button
        type="button"
        class="pb-3 border-b-2 transition-colors"
        :class="activeTab === 'ACCOUNTS' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-900'"
        @click="activeTab = 'ACCOUNTS'"
      >
        Contas ({{ accounts.length }})
      </button>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <div v-if="successMessage" class="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
      {{ successMessage }}
    </div>
    <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
          <ShieldCheck class="w-5 h-5" />
        </div>
        <div>
          <h2 class="text-sm font-semibold text-slate-900">Backup & Segurança Local</h2>
          <p class="text-xs text-slate-500 mt-0.5">
            Gera uma cópia consistente da base de dados SQLite local sem interromper o servidor.
            Com passphrase (mín. 8 caracteres), o backup sai encriptado (.sqlite.enc, AES-256-GCM);
            sem passphrase sai em claro — guarda-o num sítio seguro.
          </p>
        </div>
      </div>

      <input
        v-model="backupPassphrase"
        type="password"
        autocomplete="new-password"
        placeholder="Passphrase (opcional)"
        class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 shrink-0"
      />
      <button
        type="button"
        :disabled="downloadingBackup"
        class="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 shrink-0"
        @click="handleDownloadBackup"
      >
        <Download class="w-4 h-4" />
        {{ downloadingBackup ? 'A gerar backup...' : backupPassphrase ? 'Descarregar Backup Encriptado' : 'Descarregar Backup (.sqlite)' }}
      </button>
    </div>

    <RulesSettingsTab
      v-if="activeTab === 'RULES'"
      :rules="rules"
      :categories="categories"
      :accounts="accounts"
      @refresh="loadAllData"
      @error="showError"
      @success="showSuccess"
    />

    <CategoriesSettingsTab
      v-else-if="activeTab === 'CATEGORIES'"
      :categories="categories"
      @refresh="loadAllData"
      @error="showError"
    />

    <AccountsSettingsTab
      v-else
      :accounts="accounts"
      @refresh="loadAllData"
      @error="showError"
    />
  </div>
</template>