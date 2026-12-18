<script setup>
// Imports
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { UploadCloud, Sparkles, Sliders, ShieldCheck, Download } from 'lucide-vue-next';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import { tagService } from '../services/tagService.js';
import { personService } from '../services/personService.js';
import { backupService } from '../services/backupService.js';
import ImportQuarantineView from './ImportQuarantineView.vue';
import CleanupAutomationTab from '../components/maintenance/CleanupAutomationTab.vue';
import RulesSettingsTab from '../components/settings/RulesSettingsTab.vue';
import CategoriesSettingsTab from '../components/settings/CategoriesSettingsTab.vue';
import TagsSettingsTab from '../components/settings/TagsSettingsTab.vue';
import AccountsSettingsTab from '../components/settings/AccountsSettingsTab.vue';

// Variables
const route = useRoute();
const router = useRouter();
const ALLOWED_TABS = ['IMPORT', 'CLEANUP', 'STRUCTURE', 'BACKUP'];

const activeTab = ref(ALLOWED_TABS.includes(route.query.tab) ? route.query.tab : 'IMPORT');
const structureSubTab = ref('RULES'); // 'RULES' | 'TAGS' | 'CATEGORIES' | 'ACCOUNTS'

const accounts = ref([]);
const categories = ref([]);
const rules = ref([]);
const tags = ref([]);
const people = ref([]);
const downloadingBackup = ref(false);
const backupPassphrase = ref('');
const errorMessage = ref('');
const successMessage = ref('');

// Helper Methods
function selectMainTab(tab) {
  activeTab.value = tab;
  router.replace({ query: { tab } });
}

function showSuccess(msg) {
  errorMessage.value = '';
  successMessage.value = msg;
  setTimeout(() => { successMessage.value = ''; }, 6000);
}

function showError(msg) {
  successMessage.value = '';
  errorMessage.value = msg;
}

// Main Logic
async function loadStructureData() {
  try {
    const [accList, catList, ruleList, tagList, pplList] = await Promise.all([
      accountService.getAll(),
      categoryService.getAll(),
      ruleService.getAll(),
      tagService.getAll(),
      personService.getAll()
    ]);
    accounts.value = accList;
    categories.value = catList;
    rules.value = ruleList;
    tags.value = tagList;
    people.value = pplList;
  } catch (error) {
    showError(error.message);
  }
}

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

// Lifecycle
onMounted(loadStructureData);
watch(() => route.query.tab, (nextTab) => {
  if (ALLOWED_TABS.includes(nextTab)) {
    activeTab.value = nextTab;
  }
});
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">Centro de Manutenção</h1>
      <p class="text-sm text-muted">Importação, limpeza automática, estrutura (Categorias, Tags, Regras 2.0, Contas) e Backup</p>
    </div>

    <!-- 4 Separadores Principais -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'IMPORT'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        :aria-pressed="activeTab === 'IMPORT'"
        @click="selectMainTab('IMPORT')"
      >
        <UploadCloud class="w-4 h-4 shrink-0" />
        <span>Importar & Quarentena</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'CLEANUP'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        :aria-pressed="activeTab === 'CLEANUP'"
        @click="selectMainTab('CLEANUP')"
      >
        <Sparkles class="w-4 h-4 shrink-0" />
        <span>Limpeza & Automação</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'STRUCTURE'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        :aria-pressed="activeTab === 'STRUCTURE'"
        @click="selectMainTab('STRUCTURE')"
      >
        <Sliders class="w-4 h-4 shrink-0" />
        <span>Estrutura & Motor</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'BACKUP'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        :aria-pressed="activeTab === 'BACKUP'"
        @click="selectMainTab('BACKUP')"
      >
        <ShieldCheck class="w-4 h-4 shrink-0" />
        <span>Backup (.sqlite)</span>
      </button>
    </div>

    <div v-if="errorMessage" role="alert" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ errorMessage }}
    </div>

    <div v-if="successMessage" role="status" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong">
      {{ successMessage }}
    </div>

    <!-- Tab 1: Importar & Quarentena -->
    <ImportQuarantineView v-if="activeTab === 'IMPORT'" />

    <!-- Tab 2: Limpeza & Automação -->
    <CleanupAutomationTab
      v-else-if="activeTab === 'CLEANUP'"
      :categories="categories"
      @success="showSuccess"
      @error="showError"
      @refresh="loadStructureData"
    />

    <!-- Tab 3: Estrutura & Motor -->
    <div v-else-if="activeTab === 'STRUCTURE'" class="space-y-5">
      <div class="flex flex-wrap gap-2 border-b border-line pb-3">
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'RULES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'RULES'"
          @click="structureSubTab = 'RULES'"
        >
          Regras 2.0 ({{ rules.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'TAGS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'TAGS'"
          @click="structureSubTab = 'TAGS'"
        >
          Tags ({{ tags.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'CATEGORIES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'CATEGORIES'"
          @click="structureSubTab = 'CATEGORIES'"
        >
          Categorias ({{ categories.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'ACCOUNTS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'ACCOUNTS'"
          @click="structureSubTab = 'ACCOUNTS'"
        >
          Contas ({{ accounts.length }})
        </button>
      </div>

      <RulesSettingsTab
        v-if="structureSubTab === 'RULES'"
        :rules="rules"
        :categories="categories"
        :accounts="accounts"
        :people="people"
        :tags="tags"
        @refresh="loadStructureData"
        @error="showError"
        @success="showSuccess"
      />

      <TagsSettingsTab
        v-else-if="structureSubTab === 'TAGS'"
        :tags="tags"
        @refresh="loadStructureData"
        @error="showError"
      />

      <CategoriesSettingsTab
        v-else-if="structureSubTab === 'CATEGORIES'"
        :categories="categories"
        @refresh="loadStructureData"
        @error="showError"
      />

      <AccountsSettingsTab
        v-else
        :accounts="accounts"
        @refresh="loadStructureData"
        @error="showError"
      />
    </div>

    <!-- Tab 4: Backup -->
    <div v-else class="bg-surface rounded-xl border border-line p-6 shadow-sm space-y-4">
      <div class="flex items-start gap-3">
        <div class="w-11 h-11 rounded-xl bg-positive-soft text-positive flex items-center justify-center shrink-0">
          <ShieldCheck class="w-6 h-6" />
        </div>
        <div>
          <h2 class="text-base font-bold text-ink">Backup & Segurança Local</h2>
          <p class="text-sm text-muted mt-1">
            Gera uma cópia consistente a quente da base de dados SQLite local sem interromper o servidor.
            Com passphrase (mín. 8 caracteres), o backup sai encriptado (.sqlite.enc, AES-256-GCM);
            sem passphrase sai em claro. Guarda o ficheiro num local seguro — nunca no GitHub.
          </p>
        </div>
      </div>

      <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div class="flex-1">
          <label for="backup-passphrase" class="mb-1 block text-xs font-medium text-ink-2">
            Passphrase (opcional, mín. 8 caracteres)
          </label>
          <input
            id="backup-passphrase"
            v-model="backupPassphrase"
            type="password"
            autocomplete="new-password"
            placeholder="Sem passphrase = backup em claro"
            class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
          />
        </div>
        <button
          type="button"
          :disabled="downloadingBackup"
          class="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-inkbtn px-5 py-2.5 text-sm font-semibold text-inkbtn-ink hover:bg-inkbtn-hover disabled:opacity-50"
          @click="handleDownloadBackup"
        >
          <Download class="w-4 h-4" aria-hidden="true" />
          {{ downloadingBackup ? 'A gerar backup...' : backupPassphrase ? 'Descarregar Backup Encriptado' : 'Descarregar Backup (.sqlite)' }}
        </button>
      </div>
    </div>
  </div>
</template>