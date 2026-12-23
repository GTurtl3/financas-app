<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { UploadCloud, Sparkles, Sliders } from 'lucide-vue-next';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import { tagService } from '../services/tagService.js';
import { personService } from '../services/personService.js';
import ImportQuarantineView from './ImportQuarantineView.vue';
import CleanupAutomationTab from '../components/maintenance/CleanupAutomationTab.vue';
import SystemBackupPanel from '../components/maintenance/SystemBackupPanel.vue';
import RulesSettingsTab from '../components/settings/RulesSettingsTab.vue';
import CategoriesSettingsTab from '../components/settings/CategoriesSettingsTab.vue';
import TagsSettingsTab from '../components/settings/TagsSettingsTab.vue';
import AccountsSettingsTab from '../components/settings/AccountsSettingsTab.vue';
import { importService } from '../services/importService.js';

// --- Public API ---
const props = defineProps({
  section: { type: String, default: 'system' }
});

// Variables
const route = useRoute();
const router = useRouter();
const ALLOWED_TABS = computed(() => props.section === 'organize' ? ['IMPORT', 'CLEANUP', 'STRUCTURE'] : ['BACKUP']);
const activeTab = ref(ALLOWED_TABS.value.includes(route.query.tab) ? route.query.tab : ALLOWED_TABS.value[0]);
const structureSubTab = ref('RULES'); // 'RULES' | 'TAGS' | 'CATEGORIES' | 'ACCOUNTS'

const accounts = ref([]);
const categories = ref([]);
const rules = ref([]);
const tags = ref([]);
const people = ref([]);
const errorMessage = ref('');
const organizeBreakdown = ref(null);
const successMessage = ref('');

// Helper Methods
function selectMainTab(tab) {
  activeTab.value = tab;
  router.replace({ query: { tab } });
}

let successTimer = null;
function showSuccess(msg) {
  errorMessage.value = '';
  successMessage.value = msg;
  clearTimeout(successTimer);
  successTimer = setTimeout(() => { successMessage.value = ''; }, 6000);
}

function showError(msg) {
  successMessage.value = '';
  errorMessage.value = msg;
}

// Main Logic
async function loadStructureData() {
  // Cada lista entra logo que chega: contas não esperam por regras/pessoas.
  const loads = [
    accountService.getAll().then((v) => { accounts.value = v; }),
    categoryService.getAll().then((v) => { categories.value = v; }),
    ruleService.getAll().then((v) => { rules.value = v; }),
    tagService.getAll().then((v) => { tags.value = v; }),
    personService.getAll().then((v) => { people.value = v; })
  ];
  const results = await Promise.allSettled(loads);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) showError(failed.reason?.message || t('Erro ao carregar dados.'));
}

// Lifecycle
async function loadOrganizeBreakdown() {
  try {
    organizeBreakdown.value = await importService.getQuarantineCount();
  } catch (error) {
    // Manter último valor, mas a falha fica visível (não catch vazio).
    showError(t('Não foi possível atualizar o resumo por organizar: {0}', [error.message]));
  }
}
onMounted(() => { loadStructureData(); loadOrganizeBreakdown(); window.addEventListener('organize-updated', loadOrganizeBreakdown); });
onUnmounted(() => {
  window.removeEventListener('organize-updated', loadOrganizeBreakdown);
  clearTimeout(successTimer);
});
watch(() => route.query.tab, (nextTab) => {
  if (ALLOWED_TABS.value.includes(nextTab)) {
    activeTab.value = nextTab;
  }
});
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">{{ props.section === 'organize' ? t('Organizar') : t('Sistema') }}</h1>
      <p class="text-sm text-muted">{{ props.section === 'organize' ? t('Importa extratos, revê duplicados e trata do que falta categorizar.') : t('Backup, segurança, sessões e recuperação da base de dados local.') }}</p>
      <ul v-if="props.section === 'organize' && organizeBreakdown" class="mt-3 flex flex-wrap gap-2 text-sm" :aria-label="t('Resumo por organizar')">
        <li class="rounded-full border border-line bg-surface px-3 py-1.5">{{ t('Quarentena') }}: <strong>{{ organizeBreakdown.pending }}</strong></li>
        <li class="rounded-full border border-line bg-surface px-3 py-1.5">{{ t('Sem categoria') }}: <strong>{{ organizeBreakdown.uncategorized }}</strong></li>
        <li v-if="typeof organizeBreakdown.suggestions === 'number'" class="rounded-full border border-line bg-surface px-3 py-1.5">{{ t('Sugestões') }}: <strong>{{ organizeBreakdown.suggestions }}</strong></li>
      </ul>
    </div>

    <!-- Separadores de Organizar (backup vive em Mais → Sistema) -->
    <div v-if="props.section === 'organize'" class="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
        <span>{{ t('Importar & Quarentena') }}</span>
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
        <span>{{ t('Limpeza & Automação') }}</span>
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
        <span>{{ t('Contas, categorias e regras') }}</span>
      </button>

    </div>

    <div v-if="errorMessage" role="alert" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ errorMessage }}
    </div>

    <div v-if="successMessage" role="status" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong">
      {{ successMessage }}
    </div>

    <!-- Tab 1: Importar & Quarentena -->
    <ImportQuarantineView v-if="activeTab === 'IMPORT'" embedded />

    <!-- Tab 2: Limpeza & Automação -->
    <CleanupAutomationTab
      v-else-if="activeTab === 'CLEANUP'"
      :categories="categories"
      :accounts="accounts"
      @success="showSuccess"
      @error="showError"
      @refresh="loadStructureData"
      @navigate="selectMainTab"
    />

    <!-- Tab 3: Contas, categorias e regras -->
    <div v-else-if="activeTab === 'STRUCTURE'" class="space-y-5">
      <div class="flex flex-wrap gap-2 border-b border-line pb-3">
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'RULES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'RULES'"
          @click="structureSubTab = 'RULES'"
        >
{{ t('Regras (') }}{{ rules.length }})
        </button>
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'TAGS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'TAGS'"
          @click="structureSubTab = 'TAGS'"
        >
{{ t('Tags (') }}{{ tags.length }})
        </button>
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'CATEGORIES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'CATEGORIES'"
          @click="structureSubTab = 'CATEGORIES'"
        >
{{ t('Categorias (') }}{{ categories.length }})
        </button>
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'ACCOUNTS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'ACCOUNTS'"
          @click="structureSubTab = 'ACCOUNTS'"
        >
{{ t('Contas (') }}{{ accounts.length }})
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
        @success="showSuccess"
      />
    </div>

    <!-- Sistema (Mais → Sistema): backup e segurança -->
    <SystemBackupPanel v-else @success="showSuccess" @error="showError" />
  </div>
</template>