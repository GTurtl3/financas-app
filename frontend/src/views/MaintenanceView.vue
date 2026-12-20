<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t, intlLocale } = useI18n();
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { UploadCloud, Sparkles, Sliders, ShieldCheck, Download } from 'lucide-vue-next';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import { tagService } from '../services/tagService.js';
import { personService } from '../services/personService.js';
import { backupService } from '../services/backupService.js';
import { authService } from '../services/authService.js';
import ImportQuarantineView from './ImportQuarantineView.vue';
import CleanupAutomationTab from '../components/maintenance/CleanupAutomationTab.vue';
import VaultSettingsSection from '../components/maintenance/VaultSettingsSection.vue';
import RulesSettingsTab from '../components/settings/RulesSettingsTab.vue';
import CategoriesSettingsTab from '../components/settings/CategoriesSettingsTab.vue';
import TagsSettingsTab from '../components/settings/TagsSettingsTab.vue';
import AccountsSettingsTab from '../components/settings/AccountsSettingsTab.vue';
import LanguageSwitcher from '../components/layout/LanguageSwitcher.vue';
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
const downloadingBackup = ref(false);
const backupPassphrase = ref('');
const autoBackup = ref(null);
const restoreFile = ref(null);
const restorePassphrase = ref('');
const recoveryKitText = ref('');
const auditEntries = ref([]);
const authSessions = ref([]);
const securityStatus = ref(null);
const diagnostic = ref(null);
const diagnosticBusy = ref(false);
const dangerConfirm = ref('');
const dangerPassphrase = ref('');
const dangerScope = ref({ delete_backups: false, delete_keys: false, delete_sessions: false });
const dangerBusy = ref(false);
const isLocalDesktop = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const pairingCode = ref('');
const newPin = ref('');
const pinSet = ref(false);
const autoLockMinutes = ref(15);
const savedAutoLockMinutes = ref(0);
const pinFeedback = ref('');
const pinFeedbackError = ref(false);
const errorMessage = ref('');
const organizeBreakdown = ref(null);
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

async function loadAuthTab() {
  authSessions.value = (await authService.sessions().catch(() => ({ sessions: [] }))).sessions;
  const status = await authService.status().catch(() => null);
  if (status) {
    pinSet.value = Boolean(status.pin_set);
    autoLockMinutes.value = Number(status.auto_lock_minutes) || 0;
    savedAutoLockMinutes.value = autoLockMinutes.value;
  }
}
async function generatePairingCode() {
  try {
    pairingCode.value = (await authService.pairingCode()).code;
  } catch (error) { showError(error.message); }
}
async function revokeAuthSession(id) {
  try {
    await authService.revokeSession(id);
    await loadAuthTab();
  } catch (error) { showError(error.message); }
}
async function savePin() {
  try {
    await authService.setPin(newPin.value, autoLockMinutes.value);
    newPin.value = '';
    await loadAuthTab();
    pinFeedbackError.value = false;
    pinFeedback.value = autoLockMinutes.value > 0
      ? t('PIN guardado. A sessão bloqueia após {0} minutos sem atividade.', [autoLockMinutes.value])
      : t('PIN guardado. O bloqueio automático está desligado (0 minutos).');
  } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
}
async function removePin() {
  try {
    await authService.removePin();
    await loadAuthTab();
    pinFeedbackError.value = false;
    pinFeedback.value = t('PIN removido.');
  } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
}
async function loadBackupTab() {
  autoBackup.value = await backupService.getSettings().catch(() => null);
  securityStatus.value = await backupService.getSecurityStatus().catch(() => null);
  auditEntries.value = await backupService.getAudit().catch(() => []);
}
async function saveAutoBackup() {
  try {
    autoBackup.value = await backupService.updateSettings({
      enabled: autoBackup.value.enabled,
      interval_hours: autoBackup.value.interval_hours
    });
    showSuccess(t('Definições de backup automático guardadas.'));
  } catch (error) { showError(error.message); }
}
async function runBackupNow() {
  try {
    const result = await backupService.runNow();
    showSuccess(t('Backup criado: {0}{1}.', [result.filename, result.encrypted ? ' (encriptado)' : ' (em claro)']));
    await loadBackupTab();
  } catch (error) { showError(error.message); }
}
async function handleRestore() {
  if (!restoreFile.value) return;
  if (!window.confirm(t('Restaurar substitui a base de dados atual (é criado um backup pré-restauro). Continuar?'))) return;
  try {
    await backupService.restore(restoreFile.value, restorePassphrase.value);
    restorePassphrase.value = '';
    showSuccess(t('Base de dados restaurada. Recarrega a página.'));
    await loadBackupTab();
  } catch (error) { showError(error.message); }
}
async function undoEntry(entry) {
  try {
    await backupService.undoAudit(entry.id);
    showSuccess(t('Ação desfeita.'));
    await loadBackupTab();
  } catch (error) { showError(error.message); }
}
async function handleDownloadBackup() {
  downloadingBackup.value = true;
  try {
    const filename = await backupService.downloadSqliteBackup(backupPassphrase.value);
    backupPassphrase.value = '';
    showSuccess(t('Backup "{0}" descarregado com sucesso.', [filename]));
  } catch (error) {
    showError(error.message);
  } finally {
    downloadingBackup.value = false;
  }
}

async function previewDiagnostic() {
  diagnosticBusy.value = true;
  try { diagnostic.value = await backupService.getAnonymizedDiagnostic(); }
  catch (error) { showError(error.message); }
  finally { diagnosticBusy.value = false; }
}
function downloadDiagnostic() {
  if (!diagnostic.value) return;
  const blob = new Blob([JSON.stringify(diagnostic.value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'financas-diagnostico-anonimizado.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
async function handleDeleteDatabase() {
  dangerBusy.value = true;
  try {
    const result = await backupService.deleteDatabase({
      confirm: dangerConfirm.value,
      passphrase: dangerPassphrase.value,
      ...dangerScope.value
    });
    showSuccess(t('Base de dados apagada e seed limpo criado. Backup verificado: {0}. Podes restaurá-lo em Restauro para desfazer.', [result.pre_delete_backup]));
    dangerConfirm.value = '';
    dangerPassphrase.value = '';
    setTimeout(() => window.location.reload(), 1500);
  } catch (error) { showError(error.message); }
  finally { dangerBusy.value = false; }
}
async function handleDownloadKit() {
  try {
    await backupService.downloadRecoveryKit();
    showSuccess(t('Kit de Recuperação descarregado. Guarda-o fora do computador.'));
  } catch (error) { showError(error.message); }
}
async function handleImportKit() {
  if (!window.confirm(t('Importar o kit substitui a chave de backup local. Continuar?'))) return;
  try {
    await backupService.importRecoveryKit(recoveryKitText.value);
    recoveryKitText.value = '';
    showSuccess(t('Kit de Recuperação importado.'));
    await loadBackupTab();
  } catch (error) { showError(error.message); }
}

// Lifecycle
async function loadOrganizeBreakdown() { organizeBreakdown.value = await importService.getQuarantineCount().catch(() => null); }
onMounted(() => { loadStructureData(); loadBackupTab(); loadAuthTab(); loadOrganizeBreakdown(); window.addEventListener('organize-updated', loadOrganizeBreakdown); });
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
      <LanguageSwitcher />
      <p class="text-sm text-muted">{{ props.section === 'organize' ? t('Importa extratos, revê duplicados e trata do que falta categorizar.') : t('Backup, segurança, sessões e recuperação da base de dados local.') }}</p>
      <ul v-if="props.section === 'organize' && organizeBreakdown" class="mt-3 flex flex-wrap gap-2 text-sm" :aria-label="t('Resumo por organizar')">
        <li class="rounded-full border border-line bg-surface px-3 py-1.5">{{ t('Quarentena') }}: <strong>{{ organizeBreakdown.pending }}</strong></li>
        <li class="rounded-full border border-line bg-surface px-3 py-1.5">{{ t('Sem categoria') }}: <strong>{{ organizeBreakdown.uncategorized }}</strong></li>
        <li v-if="typeof organizeBreakdown.suggestions === 'number'" class="rounded-full border border-line bg-surface px-3 py-1.5">{{ t('Sugestões') }}: <strong>{{ organizeBreakdown.suggestions }}</strong></li>
      </ul>
    </div>

    <!-- 4 Separadores Principais -->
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
        <span>{{ t('Estrutura & Motor') }}</span>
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
        <span>{{ t('Backup (.sqlite)') }}</span>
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
{{ t('Regras 2.0 (') }}{{ rules.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'TAGS' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'TAGS'"
          @click="structureSubTab = 'TAGS'"
        >
{{ t('Tags (') }}{{ tags.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
          :class="structureSubTab === 'CATEGORIES' ? 'bg-primary text-primary-ink' : 'bg-surface border border-line text-ink-2'"
          :aria-pressed="structureSubTab === 'CATEGORIES'"
          @click="structureSubTab = 'CATEGORIES'"
        >
{{ t('Categorias (') }}{{ categories.length }})
        </button>
        <button
          type="button"
          class="min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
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
      />
    </div>

    <!-- Tab 4: Backup -->
    <div v-else class="bg-surface rounded-xl border border-line p-6 shadow-sm space-y-4">
      <div class="flex items-start gap-3">
        <div class="w-11 h-11 rounded-xl bg-positive-soft text-positive flex items-center justify-center shrink-0">
          <ShieldCheck class="w-6 h-6" />
        </div>
        <div>
          <h2 class="text-base font-bold text-ink">{{ t('Backup & Segurança Local') }}</h2>
          <p class="text-sm text-muted mt-1">
{{ t('Gera uma cópia consistente da base de dados SQLite local sem interromper o servidor. O backup sai sempre encriptado (.sqlite.enc, AES-256-GCM) com a chave local; a passphrase opcional (mín. 8 caracteres) permite restaurá-lo noutro computador. Guarda o ficheiro num local seguro — nunca no GitHub.') }} </p>
        </div>
      </div>

      <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div class="flex-1">
          <label for="backup-passphrase" class="mb-1 block text-xs font-medium text-ink-2">
{{ t('Passphrase (opcional, mín. 8 caracteres)') }} </label>
          <input
            id="backup-passphrase"
            v-model="backupPassphrase"
            type="password"
            autocomplete="new-password"
            :placeholder="t('Opcional: sem passphrase, só a chave local desencripta')"
            class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
          />
        </div>
        <button
          type="button"
          :disabled="downloadingBackup"
          class="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-inkbtn px-5 py-2.5 text-sm font-semibold text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="handleDownloadBackup"
        >
          <Download class="w-4 h-4" aria-hidden="true" />
          {{ downloadingBackup ? t('A gerar backup...') : t('Descarregar Backup Encriptado') }}
        </button>
      </div>

      <section v-if="autoBackup" class="border-t border-line pt-4" aria-labelledby="auto-backup-titulo">
        <h3 id="auto-backup-titulo" class="text-sm font-bold text-ink">{{ t('Backup automático') }}</h3>
        <p class="text-sm text-muted mt-1">{{ t(autoBackup.note) }} {{ t('Corre enquanto o servidor estiver ligado; guarda os 10 mais recentes na pasta backups junto à BD.') }}</p>
        <div class="mt-3 flex flex-wrap items-end gap-3">
          <label class="flex min-h-[44px] items-center gap-2 text-sm text-ink">
            <input v-model="autoBackup.enabled" type="checkbox" class="h-5 w-5" />
{{ t('Ativo') }} </label>
          <div>
            <label for="auto-backup-interval" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Intervalo (horas)') }}</label>
            <input id="auto-backup-interval" v-model.number="autoBackup.interval_hours" type="number" min="1" max="720" class="min-h-[44px] w-28 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          </div>
          <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="saveAutoBackup">{{ t('Guardar') }}</button>
          <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="runBackupNow">{{ t('Fazer backup agora') }}</button>
          <span v-if="autoBackup.last_run_at" class="text-xs text-muted">{{ t('Último:') }} {{ new Date(autoBackup.last_run_at).toLocaleString(intlLocale) }}</span>
        </div>
      </section>


      <section class="border-t border-line pt-4" aria-labelledby="diagnostico-titulo">
        <h3 id="diagnostico-titulo" class="text-sm font-bold text-ink">{{ t('Diagnóstico anonimizado') }}</h3>
        <p class="text-sm text-muted mt-1">{{ t('JSON pequeno só com contagens agregadas, anos, intervalos de valores e prefixos genéricos. Não inclui descrições, nomes, contas, IBAN, valores exatos nem datas exatas. Revê a pré-visualização antes de descarregar ou partilhar.') }}</p>
        <div class="mt-3 flex flex-wrap gap-3">
          <button type="button" :disabled="diagnosticBusy" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="previewDiagnostic">{{ diagnosticBusy ? t('A gerar diagnóstico...') : t('Pré-visualizar diagnóstico') }}</button>
          <button v-if="diagnostic" type="button" class="min-h-[44px] rounded-lg bg-inkbtn px-4 py-2 text-sm font-semibold text-inkbtn-ink hover:bg-inkbtn-hover" @click="downloadDiagnostic">{{ t('Descarregar diagnóstico JSON') }}</button>
        </div>
        <pre v-if="diagnostic" class="mt-3 max-h-80 overflow-auto rounded-lg border border-line bg-surface-2 p-3 text-xs text-ink" tabindex="0" :aria-label="t('Pré-visualização do diagnóstico anonimizado')">{{ JSON.stringify(diagnostic, null, 2) }}</pre>
      </section>

      <section class="border-t border-line pt-4" aria-labelledby="kit-titulo">
        <h3 id="kit-titulo" class="text-sm font-bold text-ink">{{ t('Kit de Recuperação') }}</h3>
        <p class="text-sm text-muted mt-1">{{ t('Contém a chave que desencripta os backups. Guarda-o fora do computador (por exemplo, numa pen ou cofre de passwords). Quem tiver o kit consegue ler os backups — trata-o como uma password.') }}</p>
        <div class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="handleDownloadKit">{{ t('Descarregar Kit de Recuperação') }}</button>
          <div class="flex-1">
            <label for="recovery-kit" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Colar kit para importar (JSON ou chave)') }}</label>
            <input id="recovery-kit" v-model="recoveryKitText" type="password" autocomplete="off" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          </div>
          <button type="button" :disabled="!recoveryKitText" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="handleImportKit">{{ t('Importar kit') }}</button>
        </div>
      </section>

      <section class="border-t border-line pt-4" aria-labelledby="restauro-titulo">
        <h3 id="restauro-titulo" class="text-sm font-bold text-ink">{{ t('Restauro') }}</h3>
        <p class="text-sm text-muted mt-1">{{ t('Substitui a base de dados atual pelo ficheiro escolhido (.sqlite ou .sqlite.enc). Antes, é criado automaticamente um backup pré-restauro.') }}</p>
        <div class="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div class="flex-1">
            <label for="restore-file" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Ficheiro de backup') }}</label>
            <input id="restore-file" type="file" accept=".sqlite,.enc" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" @change="restoreFile = $event.target.files[0] || null" />
          </div>
          <div class="flex-1">
            <label for="restore-passphrase" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Passphrase (se encriptado)') }}</label>
            <input id="restore-passphrase" v-model="restorePassphrase" type="password" autocomplete="current-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          </div>
          <button type="button" :disabled="!restoreFile" class="min-h-[44px] rounded-lg bg-negative-solid px-5 py-2.5 text-sm font-semibold text-white" @click="handleRestore">{{ t('Restaurar') }}</button>
        </div>
      </section>


      <section class="border-t border-line pt-4" aria-labelledby="auth-titulo">
        <h3 id="auth-titulo" class="text-sm font-bold text-ink">{{ t('Sessões e emparelhamento') }}</h3>
        <p class="text-sm text-muted mt-1">{{ t('Cada dispositivo precisa de sessão própria, válida 30 dias e mantida após reiniciar a app (o PIN pode voltar a bloquear). Gera um código (válido 2 minutos, uso único) e escreve-o no telemóvel. Revoga sessões que já não reconheças.') }}</p>
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="generatePairingCode">{{ t('Gerar código de emparelhamento') }}</button>
          <strong v-if="pairingCode" class="text-lg tracking-widest text-ink">{{ pairingCode }}</strong>
        </div>
        <ul class="mt-3 space-y-2">
          <li v-for="session in authSessions" :key="session.id" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
            <span class="text-ink">{{ session.label }} <span v-if="session.current" class="text-muted">({{ t('esta sessão') }})</span></span>
            <button type="button" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2" @click="revokeAuthSession(session.id)">{{ t('Revogar') }}</button>
          </li>
        </ul>
        <p class="mt-4 text-sm text-muted" role="status">
          {{ pinSet
            ? (savedAutoLockMinutes > 0
              ? t('PIN definido. A sessão bloqueia após {0} minutos sem atividade na app.', [savedAutoLockMinutes])
              : t('PIN definido. O bloqueio automático está desligado (0 minutos).'))
            : t('Ainda não há PIN definido.') }}
        </p>
        <div class="mt-2 flex flex-wrap items-end gap-3">
          <div>
            <label for="new-pin" class="mb-1 block text-xs font-medium text-ink-2">{{ t('PIN de bloqueio (4 a 8 dígitos)') }}</label>
            <input id="new-pin" v-model="newPin" type="password" inputmode="numeric" autocomplete="new-password" class="min-h-[44px] w-40 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          </div>
          <div>
            <label for="auto-lock" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Bloquear após (minutos, 0 = nunca)') }}</label>
            <input id="auto-lock" v-model.number="autoLockMinutes" type="number" min="0" max="1440" class="min-h-[44px] w-28 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          </div>
          <button type="button" :disabled="!pinSet && !newPin" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="savePin">{{ t('Guardar PIN') }}</button>
          <button type="button" :disabled="!pinSet" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="removePin">{{ t('Remover PIN') }}</button>
        </div>
        <p v-if="pinSet" class="mt-2 text-xs text-muted">{{ t('Para mudar só os minutos, deixa o PIN vazio e guarda. Para trocar o PIN, escreve o novo.') }}</p>
        <p class="mt-2 text-xs text-muted">{{ t('O PIN bloqueia a sessão e a API neste dispositivo; não encripta a base de dados. Para encriptar os dados em disco, ativa o Cofre abaixo. Um PIN de 6 a 8 dígitos é mais seguro.') }}</p>
        <p v-if="pinFeedback" class="mt-2 text-sm font-medium" :class="pinFeedbackError ? 'text-negative' : 'text-positive-strong'" :role="pinFeedbackError ? 'alert' : 'status'">{{ pinFeedback }}</p>
      </section>

      <VaultSettingsSection @success="showSuccess" @error="showError" />

      <section v-if="securityStatus" class="border-t border-line pt-4" aria-labelledby="seguranca-titulo">
        <h3 id="seguranca-titulo" class="text-sm font-bold text-ink">{{ t('Painel de segurança') }}</h3>
        <ul class="mt-2 space-y-1 text-sm text-muted">
          <li>{{ t('Autenticação local:') }} {{ securityStatus.auth.enabled ? t('ativa') : t('desativada') }} · {{ t('Sessões:') }} {{ securityStatus.auth.sessions }} · PIN: {{ securityStatus.auth.pin_set ? t('definido') : t('não definido') }}</li>
          <li>{{ t('Backups encriptados:') }} {{ securityStatus.backups.encrypted ? t('sim') : t('não') }} · {{ t('Chave local:') }} {{ securityStatus.backups.key_present ? t('presente') : t('em falta') }} · {{ t('Guardados:') }} {{ securityStatus.backups.stored_count }}</li>
          <li>{{ t('Permissões dos ficheiros (0700/0600):') }} {{ securityStatus.permissions_ok ? t('corretas') : t('verificar') }}</li>
          <li v-for="entry in securityStatus.permissions.filter((e) => e.exists)" :key="entry.name" class="text-xs">{{ entry.name }}: {{ entry.mode }} / {{ entry.expected }}</li>
          <li v-if="securityStatus.database_writable === false" class="font-semibold text-negative">{{ t('A base de dados está só de leitura (permissões do volume). Atualiza a app e recria o contentor; os dados não foram perdidos.') }}</li>
          <li v-if="securityStatus.database_encrypted_at_rest">{{ t('Cofre ativo: a base de dados está encriptada em repouso.') }}</li>
          <li v-else>{{ t('A base de dados não está encriptada em repouso. Ativa o Cofre acima ou a encriptação de disco do sistema (BitLocker, FileVault ou LUKS).') }}</li>
        </ul>
      </section>

      <section v-if="isLocalDesktop" class="border-t border-negative-line pt-4" aria-labelledby="zona-perigo-titulo">
        <h3 id="zona-perigo-titulo" class="text-sm font-bold text-negative">{{ t('Zona de perigo — apagar base de dados') }}</h3>
        <p class="text-sm text-muted mt-1">{{ t('Só neste computador (localhost) e com confirmação de PIN recente. Antes de apagar, é criado e verificado um backup encriptado; podes restaurá-lo depois para desfazer. A app recomeça com seed limpo.') }}</p>
        <fieldset class="mt-3 space-y-2 text-sm text-ink">
          <legend class="font-medium">{{ t('Âmbito opcional') }}</legend>
          <label class="flex min-h-[44px] items-center gap-2"><input v-model="dangerScope.delete_backups" type="checkbox" class="h-5 w-5" />{{ t('Apagar backups antigos (mantém o backup pré-eliminação)') }}</label>
          <label class="flex min-h-[44px] items-center gap-2"><input v-model="dangerScope.delete_keys" type="checkbox" class="h-5 w-5" />{{ t('Apagar chaves e PIN (exige passphrase de backup)') }}</label>
          <label class="flex min-h-[44px] items-center gap-2"><input v-model="dangerScope.delete_sessions" type="checkbox" class="h-5 w-5" />{{ t('Revogar todas as sessões') }}</label>
        </fieldset>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label for="danger-confirm" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Escreve {0} para confirmar', [t('APAGAR')]) }}</label>
            <input id="danger-confirm" v-model="dangerConfirm" type="text" autocomplete="off" class="min-h-[44px] w-full rounded-lg border border-negative-line bg-surface px-3 py-2 text-sm text-ink" />
          </div>
          <div v-if="dangerScope.delete_keys">
            <label for="danger-passphrase" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Passphrase do backup (mín. 8 caracteres)') }}</label>
            <input id="danger-passphrase" v-model="dangerPassphrase" type="password" autocomplete="new-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
          </div>
        </div>
        <button type="button" :disabled="dangerBusy || dangerConfirm.trim().toUpperCase() !== t('APAGAR') || (dangerScope.delete_keys && dangerPassphrase.length < 8)" class="mt-3 min-h-[44px] rounded-lg bg-negative-solid px-5 py-2.5 text-sm font-semibold text-white" @click="handleDeleteDatabase">{{ dangerBusy ? t('A apagar...') : t('Apagar base de dados') }}</button>
      </section>

      <section class="border-t border-line pt-4" aria-labelledby="auditoria-titulo">
        <h3 id="auditoria-titulo" class="text-sm font-bold text-ink">{{ t('Registo de auditoria local') }}</h3>
        <p v-if="!auditEntries.length" class="text-sm text-muted mt-1">{{ t('Sem registos ainda.') }}</p>
        <ul v-else class="mt-2 space-y-2">
          <li v-for="entry in auditEntries" :key="entry.id" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
            <span class="text-ink">{{ entry.action }} <span class="text-muted">· {{ entry.created_at }}</span></span>
            <button v-if="entry.undoable" type="button" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2" @click="undoEntry(entry)">{{ t('Desfazer eliminação') }}</button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>