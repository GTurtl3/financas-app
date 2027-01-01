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
import { importService } from '../services/importService.js';
import PageHeader from '../components/layout/PageHeader.vue';
import { defaultOrganizeTab } from '../utils/queryState.ts';
import { asyncTab } from '../utils/asyncTab.ts';

const ImportQuarantineView = asyncTab(() => import('./ImportQuarantineView.vue'));
const CleanupAutomationTab = asyncTab(() => import('../components/maintenance/CleanupAutomationTab.vue'));
const SystemBackupPanel = asyncTab(() => import('../components/maintenance/SystemBackupPanel.vue'));
const RulesSettingsTab = asyncTab(() => import('../components/settings/RulesSettingsTab.vue'));
const CategoriesSettingsTab = asyncTab(() => import('../components/settings/CategoriesSettingsTab.vue'));
const TagsSettingsTab = asyncTab(() => import('../components/settings/TagsSettingsTab.vue'));
const AccountsSettingsTab = asyncTab(() => import('../components/settings/AccountsSettingsTab.vue'));

// --- Public API ---
const props = defineProps({
  section: { type: String, default: 'system' }
});

// Variables
const route = useRoute();
const router = useRouter();
const ALLOWED_TABS = computed(() => props.section === 'organize' ? ['IMPORT', 'CLEANUP', 'STRUCTURE'] : ['BACKUP']);
const activeTab = ref(ALLOWED_TABS.value.includes(route.query.tab) ? route.query.tab : (props.section === 'organize' ? 'CLEANUP' : 'BACKUP'));
const tabChosenByUser = ref(ALLOWED_TABS.value.includes(route.query.tab));
const structureSubTab = ref(['RULES','TAGS','CATEGORIES','ACCOUNTS'].includes(route.query.structure) ? route.query.structure : 'RULES');

const accounts = ref([]);
const categories = ref([]);
const rules = ref([]);
const tags = ref([]);
const people = ref([]);
const errorMessage = ref('');
const organizeBreakdown = ref(null);
const successMessage = ref('');

// Helper Methods
function onTabKeydown(event) {
  if (!['ArrowRight','ArrowLeft','Home','End'].includes(event.key)) return;
  const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]')];
  const current = tabs.indexOf(document.activeElement);
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus(); tabs[next].click();
}
function selectMainTab(tab) {
  tabChosenByUser.value = true;
  activeTab.value = tab;
  router.push({ query: tab === 'STRUCTURE' ? { tab, structure: structureSubTab.value } : { tab } });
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
    if (props.section === 'organize' && !tabChosenByUser.value) {
      activeTab.value = defaultOrganizeTab(organizeBreakdown.value);
    }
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
  if (ALLOWED_TABS.value.includes(nextTab)) activeTab.value = nextTab;
});
watch(() => route.query.structure, (next) => {
  if (['RULES','TAGS','CATEGORIES','ACCOUNTS'].includes(next)) structureSubTab.value = next;
});
</script>

<template>
  <div class="space-y-6">
    <PageHeader v-if="props.section !== 'organize'" :parent-label="t('Avançado')" parent-to="/mais"
      :title="t('Sistema')" :description="t('Backup, segurança, sessões e recuperação da base de dados local.')" />
    <div v-else>
      <h1 class="text-2xl font-bold text-ink">{{ t('Organizar') }}</h1>
      <p class="text-sm text-muted">{{ t('Importa extratos, revê duplicados e trata do que falta categorizar.') }}</p>
      <div v-if="organizeBreakdown" class="mt-3 flex flex-wrap gap-2 text-sm" :aria-label="t('Resumo por organizar')">
        <button type="button" class="min-h-11 rounded-full border border-line bg-surface px-3 py-1.5 hover:bg-surface-2" @click="selectMainTab('IMPORT')">{{ t('Quarentena') }}: <strong>{{ organizeBreakdown.pending }}</strong></button>
        <button type="button" class="min-h-11 rounded-full border border-line bg-surface px-3 py-1.5 hover:bg-surface-2" @click="selectMainTab('CLEANUP')">{{ t('Sem categoria (despesas/entradas, todos os anos)') }}: <strong>{{ organizeBreakdown.uncategorized }}</strong></button>
        <button v-if="typeof organizeBreakdown.suggestions === 'number'" type="button" class="min-h-11 rounded-full border border-line bg-surface px-3 py-1.5 hover:bg-surface-2" @click="selectMainTab('CLEANUP')">{{ t('Sugestões') }}: <strong>{{ organizeBreakdown.suggestions }}</strong></button>
      </div>
    </div>

    <!-- Separadores de Organizar (backup vive em Mais → Sistema) -->
    <div v-if="props.section === 'organize'" class="grid grid-cols-1 sm:grid-cols-3 gap-2" role="tablist" :aria-label="t('Organizar')" @keydown="onTabKeydown">
      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'IMPORT'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        id="organize-tab-import" aria-controls="organize-panel-import" role="tab" :aria-selected="activeTab === 'IMPORT'" :tabindex="activeTab === 'IMPORT' ? 0 : -1"
        @click="selectMainTab('IMPORT')"
      >
        <UploadCloud class="w-4 h-4 shrink-0" />
        <span>{{ t('Importar') }}</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'CLEANUP'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        id="organize-tab-cleanup" aria-controls="organize-panel-cleanup" role="tab" :aria-selected="activeTab === 'CLEANUP'" :tabindex="activeTab === 'CLEANUP' ? 0 : -1"
        @click="selectMainTab('CLEANUP')"
      >
        <Sparkles class="w-4 h-4 shrink-0" />
        <span>{{ t('Rever') }}</span>
      </button>

      <button
        type="button"
        class="min-h-[44px] px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        :class="activeTab === 'STRUCTURE'
          ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
          : 'bg-surface text-ink-2 border-line hover:bg-surface-2'"
        id="organize-tab-structure" aria-controls="organize-panel-structure" role="tab" :aria-selected="activeTab === 'STRUCTURE'" :tabindex="activeTab === 'STRUCTURE' ? 0 : -1"
        @click="selectMainTab('STRUCTURE')"
      >
        <Sliders class="w-4 h-4 shrink-0" />
        <span>{{ t('Avançado') }}</span>
      </button>

    </div>

    <div v-if="errorMessage" role="alert" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ errorMessage }}
    </div>

    <div v-if="successMessage" role="status" class="rounded-lg bg-positive-soft border border-positive-line p-3 text-sm text-positive-strong">
      {{ successMessage }}
    </div>

    <!-- Tab 1: Importar & Quarentena -->
    <div v-if="activeTab === 'IMPORT'" id="organize-panel-import" role="tabpanel" aria-labelledby="organize-tab-import"><ImportQuarantineView embedded /></div>

    <!-- Tab 2: Limpeza & Automação -->
    <div v-else-if="activeTab === 'CLEANUP'" id="organize-panel-cleanup" role="tabpanel" aria-labelledby="organize-tab-cleanup"><CleanupAutomationTab
      :categories="categories"
      :accounts="accounts"
      @success="showSuccess"
      @error="showError"
      @refresh="loadStructureData"
      @navigate="selectMainTab"
    /></div>

    <!-- Tab 3: Contas, categorias e regras -->
    <div v-else-if="activeTab === 'STRUCTURE'" id="organize-panel-structure" role="tabpanel" aria-labelledby="organize-tab-structure" class="space-y-5">
      <div class="flex flex-wrap gap-2 border-b border-line pb-3" role="tablist" :aria-label="t('Avançado')" @keydown="onTabKeydown">
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'RULES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          id="structure-tab-rules" aria-controls="structure-panel-rules" role="tab" :aria-selected="structureSubTab === 'RULES'" :tabindex="structureSubTab === 'RULES' ? 0 : -1"
          @click="structureSubTab = 'RULES'; router.push({ query: { tab: 'STRUCTURE', structure: 'RULES' } })"
        >
{{ t('Regras (') }}{{ rules.length }})
        </button>
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'TAGS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          id="structure-tab-tags" aria-controls="structure-panel-tags" role="tab" :aria-selected="structureSubTab === 'TAGS'" :tabindex="structureSubTab === 'TAGS' ? 0 : -1"
          @click="structureSubTab = 'TAGS'; router.push({ query: { tab: 'STRUCTURE', structure: 'TAGS' } })"
        >
{{ t('Tags (') }}{{ tags.length }})
        </button>
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'CATEGORIES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          id="structure-tab-categories" aria-controls="structure-panel-categories" role="tab" :aria-selected="structureSubTab === 'CATEGORIES'" :tabindex="structureSubTab === 'CATEGORIES' ? 0 : -1"
          @click="structureSubTab = 'CATEGORIES'; router.push({ query: { tab: 'STRUCTURE', structure: 'CATEGORIES' } })"
        >
{{ t('Categorias (') }}{{ categories.length }})
        </button>
        <button
          type="button"
          class="min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'ACCOUNTS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          id="structure-tab-accounts" aria-controls="structure-panel-accounts" role="tab" :aria-selected="structureSubTab === 'ACCOUNTS'" :tabindex="structureSubTab === 'ACCOUNTS' ? 0 : -1"
          @click="structureSubTab = 'ACCOUNTS'; router.push({ query: { tab: 'STRUCTURE', structure: 'ACCOUNTS' } })"
        >
{{ t('Contas (') }}{{ accounts.length }})
        </button>
      </div>

      <div v-if="structureSubTab === 'RULES'" id="structure-panel-rules" role="tabpanel" aria-labelledby="structure-tab-rules">
      <RulesSettingsTab
        :rules="rules"
        :categories="categories"
        :accounts="accounts"
        :people="people"
        :tags="tags"
        @refresh="loadStructureData"
        @error="showError"
        @success="showSuccess"
      />
      </div>

      <div v-else-if="structureSubTab === 'TAGS'" id="structure-panel-tags" role="tabpanel" aria-labelledby="structure-tab-tags">
      <TagsSettingsTab
        :tags="tags"
        @refresh="loadStructureData"
        @error="showError"
      />
      </div>

      <div v-else-if="structureSubTab === 'CATEGORIES'" id="structure-panel-categories" role="tabpanel" aria-labelledby="structure-tab-categories">
      <CategoriesSettingsTab
        :categories="categories"
        @refresh="loadStructureData"
        @error="showError"
      />
      </div>

      <div v-else id="structure-panel-accounts" role="tabpanel" aria-labelledby="structure-tab-accounts">
      <AccountsSettingsTab
        :accounts="accounts"
        @refresh="loadStructureData"
        @error="showError"
        @success="showSuccess"
      />
      </div>
    </div>

    <!-- Sistema (Mais → Sistema): backup e segurança -->
    <SystemBackupPanel v-else @success="showSuccess" @error="showError" />
  </div>
</template>