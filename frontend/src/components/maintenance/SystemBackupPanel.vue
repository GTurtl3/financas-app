<script setup>
// Painel de Sistema (Mais → Sistema): backup, restauro, sessões, Cofre,
// diagnóstico, zona de perigo e auditoria. Extraído de MaintenanceView;
// a vista de Organizar já não mostra backup.
// --- Imports ---
import { useI18n } from '../../i18n/index.js';
const { t, intlLocale } = useI18n();
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { backendText } from '../../utils/backendText.js';
import { useActionBusy } from '../../composables/useActionBusy.js';
import { useListControls } from '../../composables/useListControls.js';
import ListControls from '../layout/ListControls.vue';
import { ShieldCheck, Download } from 'lucide-vue-next';
import { backupService } from '../../services/backupService.js';
import { undoWithForce } from '../../services/undoWithForce.js';
import { authService } from '../../services/authService.js';
import { requestPin } from '../../services/reauthService.js';
import VaultSettingsSection from './VaultSettingsSection.vue';
import ApiTokensPanel from './ApiTokensPanel.vue';

// --- Public API ---
const emit = defineEmits(['success', 'error']);

// --- Variables ---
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
const dangerFeedback = ref('');
const dangerFeedbackError = ref(false);
const isLocalDesktop = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const pairingCode = ref('');
const newPin = ref('');
const pinSet = ref(false);
const autoLockMinutes = ref(15);
const savedAutoLockMinutes = ref(0);
const pinFeedback = ref('');
const pinFeedbackError = ref(false);
const { isBusy, run: runBusy } = useActionBusy();
const pairingSecondsLeft = ref(0);
let pairingTimer = null;
const auditSortOptions = [
  { value: 'created', label: 'Data', get: (e) => e.created_at },
  { value: 'action', label: 'Ação', get: (e) => e.action }
];
const { query: auditQuery, sortValue: auditSort, sortDir: auditSortDir, page: auditPage, visibleRows: visibleAudit, totalFiltered: auditTotal, totalPages: auditPages, toggleSortDir: toggleAuditSortDir } =
  useListControls(auditEntries, { searchText: (e) => `${e.action} ${e.created_at}`, sortOptions: auditSortOptions, pageSize: 15, defaultSort: 'created' });

// --- Helper Methods ---
async function loadAuthTab() {
  try {
    authSessions.value = (await authService.sessions()).sessions;
  } catch (error) {
    emit('error', t('Não foi possível carregar as sessões: {0}', [error.message]));
  }
  let status = null;
  try {
    status = await authService.status();
  } catch (error) {
    emit('error', t('Não foi possível carregar o estado de segurança: {0}', [error.message]));
  }
  if (status) {
    pinSet.value = Boolean(status.pin_set);
    autoLockMinutes.value = Number(status.auto_lock_minutes) || 0;
    savedAutoLockMinutes.value = autoLockMinutes.value;
  }
}

async function generatePairingCode() {
  await runBusy('pairing-code', async () => {
    try {
      pairingCode.value = (await authService.pairingCode()).code;
      pairingSecondsLeft.value = 120;
      clearInterval(pairingTimer);
      pairingTimer = setInterval(() => {
        pairingSecondsLeft.value -= 1;
        if (pairingSecondsLeft.value <= 0) {
          pairingSecondsLeft.value = 0;
          pairingCode.value = '';
          clearInterval(pairingTimer);
        }
      }, 1000);
    } catch (error) { emit('error', error.message); }
  });
}
async function copyPairingCode() {
  try {
    await navigator.clipboard.writeText(pairingCode.value);
    emit('success', t('Código de emparelhamento copiado.'));
  } catch {
    emit('error', t('Não foi possível copiar automaticamente. Copia o código manualmente.'));
  }
}

async function revokeAuthSession(session) {
  const warning = session.current
    ? t('Revogar ESTA sessão? Vais ser desligado neste dispositivo e terás de emparelhar outra vez.')
    : t('Revogar a sessão "{0}"?', [session.label]);
  if (!window.confirm(warning)) return;
  await runBusy(`revoke:${session.id}`, async () => {
    try {
      await authService.revokeSession(session.id);
      await loadAuthTab();
    } catch (error) { emit('error', error.message); }
  });
}

async function savePin() {
  await runBusy('pin-save', async () => {
  try {
    await authService.setPin(newPin.value, autoLockMinutes.value);
    newPin.value = '';
    await loadAuthTab();
    pinFeedbackError.value = false;
    pinFeedback.value = autoLockMinutes.value > 0
      ? t('PIN guardado. A sessão bloqueia após {0} minutos sem atividade.', [autoLockMinutes.value])
      : t('PIN guardado. O bloqueio automático está desligado (0 minutos).');
  } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
  });
}

const AUTO_LOCK_PRESETS = [0, 5, 15, 30, 60];
async function saveAutoLock() {
  await runBusy('auto-lock-save', async () => {
    try {
      // PIN vazio = mudar só o tempo, mantendo o PIN atual.
      await authService.setPin('', autoLockMinutes.value);
      await loadAuthTab();
      pinFeedbackError.value = false;
      pinFeedback.value = autoLockMinutes.value > 0
        ? t('Tempo guardado. A sessão bloqueia após {0} minutos sem atividade.', [autoLockMinutes.value])
        : t('Tempo guardado. O bloqueio automático está desligado: nunca bloqueia sozinho.');
    } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
  });
}

async function removePin() {
  if (!window.confirm(t('Remover o PIN de bloqueio?'))) return;
  await runBusy('pin-remove', async () => {
  try {
    await authService.removePin();
    await loadAuthTab();
    pinFeedbackError.value = false;
    pinFeedback.value = t('PIN removido.');
  } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
  });
}

async function loadBackupTab() {
  const jobs = [
    [t('definições de backup'), () => backupService.getSettings(), (v) => { autoBackup.value = v; }],
    [t('estado de segurança'), () => backupService.getSecurityStatus(), (v) => { securityStatus.value = v; }],
    [t('registo de auditoria'), () => backupService.getAudit(), (v) => { auditEntries.value = v; }]
  ];
  const results = await Promise.allSettled(jobs.map(([, run]) => run()));
  const failed = [];
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') jobs[i][2](result.value);
    else failed.push(jobs[i][0]);
  });
  if (failed.length) emit('error', t('Não foi possível carregar: {0}.', [failed.join(', ')]));
}

async function saveAutoBackup() {
  await runBusy('auto-backup-save', async () => {
  try {
    autoBackup.value = await backupService.updateSettings({
      enabled: autoBackup.value.enabled,
      interval_hours: autoBackup.value.interval_hours
    });
    emit('success', t('Definições de backup automático guardadas.'));
  } catch (error) { emit('error', error.message); }
  });
}

async function runBackupNow() {
  await runBusy('backup-now', async () => {
  try {
    const result = await backupService.runNow();
    emit('success', t('Backup criado: {0}{1}.', [result.filename, result.encrypted ? ` (${t('encriptado')})` : ` (${t('em claro')})`]));
    await loadBackupTab();
  } catch (error) { emit('error', error.message); }
  });
}

async function handleRestore() {
  if (!restoreFile.value) return;
  if (!window.confirm(t('Restaurar substitui a base de dados atual (é criado um backup pré-restauro). Continuar?'))) return;
  await runBusy('restore', async () => {
  try {
    await backupService.restore(restoreFile.value, restorePassphrase.value);
    restorePassphrase.value = '';
    emit('success', t('Base de dados restaurada. Recarrega a página.'));
    await loadBackupTab();
  } catch (error) { emit('error', error.message); }
  });
}

async function undoEntry(entry) {
  await runBusy(`audit-undo:${entry.id}`, async () => {
  try {
    await undoWithForce((force) => backupService.undoAudit(entry.id, force));
    emit('success', t('Ação desfeita.'));
    await loadBackupTab();
  } catch (error) { emit('error', error.message); }
  });
}

async function handleDownloadBackup() {
  if (downloadingBackup.value) return;
  downloadingBackup.value = true;
  try {
    const filename = await backupService.downloadSqliteBackup(backupPassphrase.value);
    backupPassphrase.value = '';
    emit('success', t('Backup "{0}" descarregado com sucesso.', [filename]));
  } catch (error) {
    emit('error', error.message);
  } finally {
    downloadingBackup.value = false;
  }
}

async function previewDiagnostic() {
  if (diagnosticBusy.value) return;
  diagnosticBusy.value = true;
  try { diagnostic.value = await backupService.getAnonymizedDiagnostic(); }
  catch (error) { emit('error', error.message); }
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
  if (dangerBusy.value) return;
  dangerBusy.value = true;
  dangerFeedback.value = '';
  try {
    // PIN sempre, neste pedido: a janela de 5 min de uma reautenticação
    // anterior não chega para apagar a BD. PIN errado volta a pedir.
    let result;
    let pinError = '';
    for (;;) {
      const pin = await requestPin(pinError);
      try {
        result = await backupService.deleteDatabase({
          confirm: dangerConfirm.value,
          passphrase: dangerPassphrase.value,
          ...dangerScope.value,
          pin
        });
        break;
      } catch (error) {
        if (error.code !== 'PIN_INVALID') throw error;
        pinError = t('PIN incorreto.');
      }
    }
    // Feedback junto ao botão: o banner da vista fica no topo da página,
    // longe da zona de perigo — um erro só lá parecia "não acontece nada".
    dangerFeedbackError.value = false;
    dangerFeedback.value = t('Base de dados apagada e seed limpo criado. Backup verificado: {0}. Podes restaurá-lo em Restauro para desfazer.', [result.pre_delete_backup]);
    emit('success', dangerFeedback.value);
    dangerConfirm.value = '';
    dangerPassphrase.value = '';
    setTimeout(() => window.location.reload(), 1500);
  } catch (error) {
    dangerFeedbackError.value = true;
    dangerFeedback.value = error.message;
    emit('error', error.message);
  }
  finally { dangerBusy.value = false; }
}

async function handleDownloadKit() {
  await runBusy('kit-download', async () => {
  try {
    await backupService.downloadRecoveryKit();
    emit('success', t('Kit de Recuperação descarregado. Guarda-o fora do computador.'));
  } catch (error) { emit('error', error.message); }
  });
}

async function handleImportKit() {
  if (!window.confirm(t('Importar o kit substitui a chave de backup local. Continuar?'))) return;
  await runBusy('kit-import', async () => {
  try {
    await backupService.importRecoveryKit(recoveryKitText.value);
    recoveryKitText.value = '';
    emit('success', t('Kit de Recuperação importado.'));
    await loadBackupTab();
  } catch (error) { emit('error', error.message); }
  });
}

// --- Lifecycle ---
onMounted(() => { loadBackupTab(); loadAuthTab(); });
onUnmounted(() => clearInterval(pairingTimer));
</script>

<template>
  <div class="bg-surface rounded-xl border border-line p-6 shadow-sm space-y-4">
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
      <p class="text-sm text-muted mt-1">{{ backendText(autoBackup.note) }} {{ t('Corre enquanto o servidor estiver ligado; guarda os 10 mais recentes na pasta backups junto à BD.') }}</p>
      <div class="mt-3 flex flex-wrap items-end gap-3">
        <label class="flex min-h-[44px] items-center gap-2 text-sm text-ink">
          <input v-model="autoBackup.enabled" type="checkbox" class="h-5 w-5" />
{{ t('Ativo') }} </label>
        <div>
          <label for="auto-backup-interval" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Intervalo (horas)') }}</label>
          <input id="auto-backup-interval" v-model.number="autoBackup.interval_hours" type="number" min="1" max="720" class="min-h-[44px] w-28 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" :disabled="isBusy('auto-backup-save')" @click="saveAutoBackup">{{ isBusy('auto-backup-save') ? t('A guardar…') : t('Guardar') }}</button>
        <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" :disabled="isBusy('backup-now')" @click="runBackupNow">{{ isBusy('backup-now') ? t('A fazer backup…') : t('Fazer backup agora') }}</button>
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
        <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" :disabled="isBusy('kit-download')" @click="handleDownloadKit">{{ t('Descarregar Kit de Recuperação') }}</button>
        <div class="flex-1">
          <label for="recovery-kit" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Colar kit para importar (JSON ou chave)') }}</label>
          <input id="recovery-kit" v-model="recoveryKitText" type="password" autocomplete="off" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <button type="button" :disabled="!recoveryKitText || isBusy('kit-import')" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="handleImportKit">{{ t('Importar kit') }}</button>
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
        <button type="button" :disabled="!restoreFile || isBusy('restore')" class="min-h-[44px] rounded-lg bg-negative-solid px-5 py-2.5 text-sm font-semibold text-white" @click="handleRestore">{{ isBusy('restore') ? t('A restaurar…') : t('Restaurar') }}</button>
      </div>
    </section>


    <section class="border-t border-line pt-4" aria-labelledby="auth-titulo">
      <h3 id="auth-titulo" class="text-sm font-bold text-ink">{{ t('Sessões e emparelhamento') }}</h3>
      <p class="text-sm text-muted mt-1">{{ t('Cada dispositivo precisa de sessão própria, válida 30 dias e mantida após reiniciar a app (o PIN pode voltar a bloquear). Gera um código (válido 2 minutos, uso único) e escreve-o no telemóvel. Revoga sessões que já não reconheças.') }}</p>
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" :disabled="isBusy('pairing-code')" @click="generatePairingCode">{{ t('Gerar código de emparelhamento') }}</button>
        <span v-if="pairingCode" class="flex flex-wrap items-center gap-2">
          <strong class="text-lg tracking-widest text-ink">{{ pairingCode }}</strong>
          <span class="text-sm text-muted" role="status">{{ t('Expira em {0} s', [pairingSecondsLeft]) }}</span>
          <button type="button" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink" @click="copyPairingCode">{{ t('Copiar código') }}</button>
        </span>
      </div>
      <ul class="mt-3 space-y-2">
        <li v-for="session in authSessions" :key="session.id" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
          <span class="text-ink">{{ session.label }} <span v-if="session.current" class="text-muted">({{ t('esta sessão') }})</span></span>
          <button type="button" :disabled="isBusy(`revoke:${session.id}`)" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2" :aria-label="session.current ? t('Revogar esta sessão') : t('Revogar sessão {0}', [session.label])" @click="revokeAuthSession(session)">{{ session.current ? t('Revogar esta sessão') : t('Revogar') }}</button>
        </li>
      </ul>
      <p class="mt-4 text-sm text-muted" role="status">
        {{ pinSet
          ? (savedAutoLockMinutes > 0
            ? t('PIN definido. A sessão bloqueia após {0} minutos sem atividade na app.', [savedAutoLockMinutes])
            : t('PIN definido. O bloqueio automático está desligado (0 minutos).'))
          : t('Ainda não há PIN definido.') }}
      </p>
      <h4 class="mt-5 text-sm font-bold text-ink">{{ t('Bloqueio automático') }}</h4>
      <p class="mt-1 text-sm text-muted">{{ t('Escolhe quanto tempo sem atividade na app até a sessão bloquear e pedir o PIN. Atividade real (clique, tecla, scroll) reinicia a contagem. Nunca = só bloqueia quando carregares em Bloquear.') }}</p>
      <div class="mt-2 flex flex-wrap gap-2" role="group" :aria-label="t('Tempo de bloqueio automático')">
        <button v-for="preset in AUTO_LOCK_PRESETS" :key="preset" type="button" class="min-h-11 rounded-lg border px-3 text-sm font-medium" :class="autoLockMinutes === preset ? 'border-line-strong bg-surface-2 text-ink' : 'border-line bg-surface text-ink-2'" :aria-pressed="autoLockMinutes === preset" @click="autoLockMinutes = preset">
          {{ preset === 0 ? t('Nunca') : t('{0} min', [preset]) }}
        </button>
      </div>
      <div class="mt-2 flex flex-wrap items-end gap-3">
        <div>
          <label for="new-pin" class="mb-1 block text-xs font-medium text-ink-2">{{ t('PIN de bloqueio (4 a 8 dígitos)') }}</label>
          <input id="new-pin" v-model="newPin" type="password" inputmode="numeric" autocomplete="new-password" class="min-h-[44px] w-40 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="auto-lock" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Bloquear após (minutos, 0 = nunca)') }}</label>
          <input id="auto-lock" v-model.number="autoLockMinutes" type="number" min="0" max="1440" class="min-h-[44px] w-28 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <button type="button" :disabled="!pinSet || isBusy('auto-lock-save')" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="saveAutoLock">{{ t('Guardar tempo de bloqueio') }}</button>
        <button type="button" :disabled="(!pinSet && !newPin) || isBusy('pin-save')" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="savePin">{{ t('Guardar PIN') }}</button>
        <button type="button" :disabled="!pinSet || isBusy('pin-remove')" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="removePin">{{ t('Remover PIN') }}</button>
      </div>
      <p v-if="pinSet" class="mt-2 text-xs text-muted">{{ t('Para mudar só os minutos, deixa o PIN vazio e guarda. Para trocar o PIN, escreve o novo.') }}</p>
      <p class="mt-2 text-xs text-muted">{{ t('O PIN bloqueia a sessão e a API neste dispositivo; não encripta a base de dados. Para encriptar os dados em disco, ativa o Cofre abaixo. Um PIN de 6 a 8 dígitos é mais seguro.') }}</p>
      <p v-if="pinFeedback" class="mt-2 text-sm font-medium" :class="pinFeedbackError ? 'text-negative' : 'text-positive-strong'" :role="pinFeedbackError ? 'alert' : 'status'">{{ pinFeedback }}</p>
    </section>

    <VaultSettingsSection @success="emit('success', $event)" @error="emit('error', $event)" />
    <ApiTokensPanel @success="emit('success', $event)" @error="emit('error', $event)" />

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
      <p class="text-sm text-muted mt-1">{{ t('Só neste computador (localhost) e com PIN pedido sempre. Antes de apagar, é criado e verificado um backup encriptado; podes restaurá-lo depois para desfazer. A app recomeça com seed limpo.') }}</p>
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
      <p v-if="dangerFeedback" class="mt-2 text-sm font-medium" :class="dangerFeedbackError ? 'text-negative' : 'text-positive-strong'" :role="dangerFeedbackError ? 'alert' : 'status'">{{ dangerFeedback }}</p>
    </section>

    <section class="border-t border-line pt-4" aria-labelledby="auditoria-titulo">
      <h3 id="auditoria-titulo" class="text-sm font-bold text-ink">{{ t('Registo de auditoria local') }}</h3>
      <p v-if="!auditEntries.length" class="text-sm text-muted mt-1">{{ t('Sem registos ainda.') }}</p>
      <template v-else>
      <div class="mt-3">
        <ListControls
          v-model:query="auditQuery" v-model:sort-value="auditSort" v-model:page="auditPage"
          :sort-dir="auditSortDir" :sort-options="auditSortOptions" :total="auditTotal" :total-pages="auditPages"
          :search-label="t('Pesquisar auditoria')" @toggle-sort-dir="toggleAuditSortDir"
        />
      </div>
      <ul class="mt-2 space-y-2">
        <li v-for="entry in visibleAudit" :key="entry.id" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
          <span class="text-ink">{{ backendText(entry.action) }} <span class="text-muted">· {{ entry.created_at }}</span></span>
          <button v-if="entry.undoable" type="button" :disabled="isBusy(`audit-undo:${entry.id}`)" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2" :aria-label="t('Desfazer eliminação de {0}', [backendText(entry.action)])" @click="undoEntry(entry)">{{ t('Desfazer eliminação') }}</button>
        </li>
      </ul>
      </template>
    </section>
  </div>
</template>
