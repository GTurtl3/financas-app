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
    const filename = await backupService.downloadSqliteBackup();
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
      <h1 class="text-2xl font-bold text-slate-900">Centro de Manutenção</h1>
      <p class="text-sm text-slate-600">Importação, limpeza automática, estrutura (Categorias, Tags, Regras 2.0, Contas) e Backup</p>
    </div>

    <!-- 4 Separadores Principais -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'IMPORT'
          ? 'bg-slate-900 text-white border-slate-900'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'"
        @click="selectMainTab('IMPORT')"
      >
        <UploadCloud class="w-4 h-4 shrink-0" />
        <span>Importar & Quarentena</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'CLEANUP'
          ? 'bg-slate-900 text-white border-slate-900'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'"
        @click="selectMainTab('CLEANUP')"
      >
        <Sparkles class="w-4 h-4 shrink-0" />
        <span>Limpeza & Automação</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'STRUCTURE'
          ? 'bg-slate-900 text-white border-slate-900'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'"
        @click="selectMainTab('STRUCTURE')"
      >
        <Sliders class="w-4 h-4 shrink-0" />
        <span>Estrutura & Motor</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'BACKUP'
          ? 'bg-slate-900 text-white border-slate-900'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'"
        @click="selectMainTab('BACKUP')"
      >
        <ShieldCheck class="w-4 h-4 shrink-0" />
        <span>Backup (.sqlite)</span>
      </button>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <div v-if="successMessage" class="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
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
      <div class="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'RULES' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700'"
          @click="structureSubTab = 'RULES'"
        >
          Regras 2.0 ({{ rules.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'TAGS' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700'"
          @click="structureSubTab = 'TAGS'"
        >
          Tags ({{ tags.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'CATEGORIES' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700'"
          @click="structureSubTab = 'CATEGORIES'"
        >
          Categorias ({{ categories.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'ACCOUNTS' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-700'"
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
    <div v-else class="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
      <div class="flex items-start gap-3">
        <div class="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
          <ShieldCheck class="w-6 h-6" />
        </div>
        <div>
          <h2 class="text-base font-bold text-slate-900">Backup & Segurança Local</h2>
          <p class="text-sm text-slate-600 mt-1">
            Gera uma cópia consistente a quente da base de dados SQLite local sem interromper o servidor.
            Guarda o ficheiro num local seguro (ex.: disco externo ou cloud encriptada) — nunca no GitHub.
          </p>
        </div>
      </div>

      <button
        type="button"
        :disabled="downloadingBackup"
        class="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        @click="handleDownloadBackup"
      >
        <Download class="w-4 h-4" />
        {{ downloadingBackup ? 'A gerar backup...' : 'Descarregar Backup (.sqlite)' }}
      </button>
    </div>
  </div>
</template>