<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { vaultService } from '../../services/vaultService.js';
import { maskSensitiveText } from '../../utils/formatters.js';

const { t, locale } = useI18n();
const emit = defineEmits(['success', 'error']);

// Variables
const status = ref(null);
const passphrase = ref('');
const passphraseConfirm = ref('');
const pendingId = ref('');
const recoveryKeyShown = ref('');
const recoveryKeyInput = ref('');
const enableConfirm = ref('');
const currentPassphrase = ref('');
const newPassphrase = ref('');
const newPassphraseConfirm = ref('');
const exportPassphrase = ref('');
const exportConfirm = ref('');
const disableCredential = ref('');
const disableConfirm = ref('');
const busy = ref(false);

// Helper Methods
async function loadStatus() {
  try {
    status.value = await vaultService.status();
  } catch (error) {
    emit('error', t('Não foi possível carregar o estado do Cofre: {0}', [error.message]));
  }
}
async function run(action, successMessage) {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
    if (successMessage) emit('success', successMessage);
    await loadStatus();
  } catch (error) {
    emit('error', error.message);
  } finally {
    busy.value = false;
  }
}
function enablePhrase() {
  return locale.value === 'en' ? 'ENABLE VAULT' : 'ATIVAR COFRE';
}
function disablePhrase() {
  return locale.value === 'en' ? 'DISABLE VAULT' : 'DESATIVAR COFRE';
}
function exportPhrase() {
  return locale.value === 'en' ? 'EXPORT' : 'EXPORTAR';
}

// Main Logic
async function prepareEnable() {
  await run(async () => {
    const prepared = await vaultService.prepare();
    pendingId.value = prepared.pending_id;
    recoveryKeyShown.value = prepared.recovery_key;
  });
}
async function enableVault() {
  await run(async () => {
    await vaultService.enable({
      pending_id: pendingId.value,
      passphrase: passphrase.value,
      passphrase_confirm: passphraseConfirm.value,
      recovery_key: recoveryKeyInput.value,
      confirm: enableConfirm.value
    });
    passphrase.value = '';
    passphraseConfirm.value = '';
    recoveryKeyInput.value = '';
    recoveryKeyShown.value = '';
    pendingId.value = '';
    enableConfirm.value = '';
  }, t('Cofre ativo. A base de dados está encriptada em repouso.'));
}
async function lockVault() {
  await run(async () => {
    await vaultService.lock();
    window.location.reload();
  });
}
async function changePassphrase() {
  await run(async () => {
    await vaultService.changePassphrase({
      current_passphrase: currentPassphrase.value,
      new_passphrase: newPassphrase.value,
      new_passphrase_confirm: newPassphraseConfirm.value
    });
    currentPassphrase.value = '';
    newPassphrase.value = '';
    newPassphraseConfirm.value = '';
  }, t('Passphrase do Cofre alterada.'));
}
async function exportPlain() {
  await run(async () => {
    await vaultService.exportPlain({
      passphrase: exportPassphrase.value,
      confirm: exportConfirm.value
    });
    exportPassphrase.value = '';
    exportConfirm.value = '';
  }, t('Base de dados exportada em claro. Guarda o ficheiro num local seguro.'));
}
async function disableVault() {
  await run(async () => {
    await vaultService.disable({
      passphrase: disableCredential.value,
      recovery_key: disableCredential.value,
      confirm: disableConfirm.value
    });
    disableCredential.value = '';
    disableConfirm.value = '';
  }, t('Cofre desativado. A base de dados voltou a ficheiro em claro.'));
}
async function deletePreVaultBackup() {
  await run(async () => {
    await vaultService.deletePreVaultBackup({
      confirm: locale.value === 'en' ? 'DELETE BACKUP' : 'APAGAR BACKUP'
    });
  }, t('Backup pré-Cofre apagado.'));
}

// Lifecycle
onMounted(loadStatus);
</script>

<template>
  <section class="border-t border-line pt-4" aria-labelledby="cofre-titulo">
    <h3 id="cofre-titulo" class="text-sm font-bold text-ink">{{ t('Cofre (base de dados encriptada)') }}</h3>
    <p class="text-sm text-muted mt-1">
      {{ t('Opcional: encripta a base de dados em repouso (AES-256-GCM). Ao arrancar, a app pede a passphrase do Cofre; sem ela, ninguém lê os dados a partir do disco. Backups continuam encriptados à parte.') }}
    </p>

    <div v-if="status && !status.enabled" class="mt-3 space-y-3">
      <p class="text-sm text-muted">{{ t('Estado: desativado. A ativação migra a base de dados atual e guarda um backup pré-Cofre verificado até ao primeiro desbloqueio.') }}</p>
      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label for="vault-passphrase" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Passphrase do Cofre (mín. 12 caracteres)') }}</label>
          <input id="vault-passphrase" v-model="passphrase" type="password" autocomplete="new-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="vault-passphrase-confirm" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Confirmar passphrase') }}</label>
          <input id="vault-passphrase-confirm" v-model="passphraseConfirm" type="password" autocomplete="new-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
      </div>
      <button type="button" :disabled="busy || passphrase.length < 12" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="prepareEnable">
        {{ t('Gerar Recovery Key') }}
      </button>
      <div v-if="recoveryKeyShown" class="space-y-3 rounded-lg border border-negative-line bg-negative-soft p-3">
        <p class="text-sm font-semibold text-negative">{{ t('Guarda esta Recovery Key fora do computador. É mostrada uma única vez e é a única forma de recuperar o Cofre se esqueceres a passphrase.') }}</p>
        <p class="break-all font-mono text-sm font-bold text-ink">{{ maskSensitiveText(recoveryKeyShown) }}</p>
        <div>
          <label for="vault-recovery-input" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Reintroduz a Recovery Key para provar que a guardaste') }}</label>
          <input id="vault-recovery-input" v-model="recoveryKeyInput" type="password" autocomplete="off" autocapitalize="characters" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="vault-enable-confirm" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Escreve {0} para ativar', [enablePhrase()]) }}</label>
          <input id="vault-enable-confirm" v-model="enableConfirm" type="text" autocomplete="off" autocapitalize="characters" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <button type="button" :disabled="busy || !recoveryKeyInput || !enableConfirm" class="min-h-[44px] rounded-lg bg-inkbtn px-5 py-2.5 text-sm font-semibold text-inkbtn-ink" @click="enableVault">
          {{ t('Ativar Cofre') }}
        </button>
      </div>
    </div>

    <div v-else-if="status && status.enabled" class="mt-3 space-y-4">
      <p class="text-sm text-muted">
        {{ status.locked ? t('Estado: ativo e bloqueado.') : t('Estado: ativo e desbloqueado.') }}
        <span v-if="status.pre_vault_backup_present">{{ t('Existe um backup pré-Cofre em claro; é apagado após o primeiro desbloqueio a partir do disco.') }}</span>
        <span v-if="status.plain_present">{{ t('Atenção: existe uma base de dados em claro junto ao Cofre.') }}</span>
      </p>
      <div class="flex flex-wrap gap-3">
        <button type="button" :disabled="busy || status.locked" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="lockVault">
          {{ t('Bloquear Cofre agora') }}
        </button>
        <button v-if="status.pre_vault_backup_present && !status.locked" type="button" :disabled="busy" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="deletePreVaultBackup">
          {{ t('Apagar backup pré-Cofre') }}
        </button>
      </div>

      <div class="grid gap-3 sm:grid-cols-3">
        <div>
          <label for="vault-current-passphrase" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Passphrase atual') }}</label>
          <input id="vault-current-passphrase" v-model="currentPassphrase" type="password" autocomplete="current-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="vault-new-passphrase" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Nova passphrase (mín. 12 caracteres)') }}</label>
          <input id="vault-new-passphrase" v-model="newPassphrase" type="password" autocomplete="new-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="vault-new-passphrase-confirm" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Confirmar nova passphrase') }}</label>
          <input id="vault-new-passphrase-confirm" v-model="newPassphraseConfirm" type="password" autocomplete="new-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
      </div>
      <button type="button" :disabled="busy || !currentPassphrase || newPassphrase.length < 12" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="changePassphrase">
        {{ t('Mudar passphrase do Cofre') }}
      </button>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label for="vault-export-passphrase" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Passphrase do Cofre para exportar') }}</label>
          <input id="vault-export-passphrase" v-model="exportPassphrase" type="password" autocomplete="current-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="vault-export-confirm" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Escreve {0} para exportar em claro', [exportPhrase()]) }}</label>
          <input id="vault-export-confirm" v-model="exportConfirm" type="text" autocomplete="off" autocapitalize="characters" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
      </div>
      <button type="button" :disabled="busy || !exportPassphrase || !exportConfirm" class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2" @click="exportPlain">
        {{ t('Exportar base de dados em claro (.sqlite)') }}
      </button>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label for="vault-disable-credential" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Passphrase ou Recovery Key para desativar') }}</label>
          <input id="vault-disable-credential" v-model="disableCredential" type="password" autocomplete="current-password" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
        <div>
          <label for="vault-disable-confirm" class="mb-1 block text-xs font-medium text-ink-2">{{ t('Escreve {0} para desativar', [disablePhrase()]) }}</label>
          <input id="vault-disable-confirm" v-model="disableConfirm" type="text" autocomplete="off" autocapitalize="characters" class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </div>
      </div>
      <button type="button" :disabled="busy || !disableCredential || !disableConfirm" class="min-h-[44px] rounded-lg bg-negative-solid px-5 py-2.5 text-sm font-semibold text-white" @click="disableVault">
        {{ t('Desativar Cofre') }}
      </button>
    </div>
  </section>
</template>
