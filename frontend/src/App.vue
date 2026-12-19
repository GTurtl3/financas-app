<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { RouterView } from 'vue-router';
import AppLayout from './components/layout/AppLayout.vue';
import LanguageSwitcher from './components/layout/LanguageSwitcher.vue';
import ReauthModal from './components/layout/ReauthModal.vue';
import { authService } from './services/authService.js';
import { vaultService } from './services/vaultService.js';
import { useI18n } from './i18n/index.js';
const { t } = useI18n();

// Variables
const ready = ref(false);
const authenticated = ref(false);
const locked = ref(false);
const pairCode = ref('');
const pin = ref('');
const vaultLocked = ref(false);
const vaultPassphrase = ref('');
const vaultRecoveryKey = ref('');
const errorMessage = ref('');

// Helper Methods
async function checkStatus() {
  try {
    const status = await authService.status();
    authenticated.value = status.authenticated;
    locked.value = status.locked;
    vaultLocked.value = Boolean(status.vault?.locked);
  } catch {
    authenticated.value = false;
  } finally {
    ready.value = true;
  }
}
async function handlePair() {
  errorMessage.value = '';
  try {
    await authService.pair(pairCode.value);
    pairCode.value = '';
    await checkStatus();
  } catch (error) { errorMessage.value = error.message; }
}
async function handleVaultUnlock() {
  errorMessage.value = '';
  try {
    const result = await vaultService.unlock({
      passphrase: vaultPassphrase.value,
      recovery_key: vaultRecoveryKey.value
    });
    if (result.recovered_from_previous) {
      errorMessage.value = t('O ficheiro atual do Cofre estava corrompido: foi recuperada a geração anterior. As últimas alterações podem ter-se perdido.');
    }
    vaultPassphrase.value = '';
    vaultRecoveryKey.value = '';
    await checkStatus();
  } catch (error) { errorMessage.value = error.message; }
}
async function handleUnlock() {
  errorMessage.value = '';
  try {
    await authService.unlock(pin.value);
    pin.value = '';
    await checkStatus();
  } catch (error) { errorMessage.value = error.message; }
}

// Lifecycle
onMounted(checkStatus);
</script>

<template>
  <ReauthModal />
  <AppLayout v-if="ready && authenticated && !locked && !vaultLocked">
    <RouterView />
  </AppLayout>
  <main v-else-if="ready" class="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
    <div class="flex items-center justify-between gap-3"><h1 class="text-2xl font-bold text-ink">{{ t('Finanças Pessoais') }}</h1><LanguageSwitcher /></div>
    <div v-if="errorMessage" role="alert" aria-live="assertive" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ errorMessage }}
    </div>
    <form v-if="authenticated && vaultLocked && !locked" class="space-y-3" @submit.prevent="handleVaultUnlock">
      <p class="text-sm text-muted">{{ t('Cofre bloqueado. Introduz a passphrase do Cofre ou a Recovery Key.') }}</p>
      <label class="block text-sm font-medium text-ink" for="vault-unlock-passphrase">{{ t('Passphrase do Cofre') }}</label>
      <input id="vault-unlock-passphrase" v-model="vaultPassphrase" type="password" autocomplete="current-password"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <label class="block text-sm font-medium text-ink" for="vault-unlock-recovery">{{ t('Recovery Key (alternativa)') }}</label>
      <input id="vault-unlock-recovery" v-model="vaultRecoveryKey" type="text" autocomplete="off" autocapitalize="characters"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <button type="submit" class="min-h-[44px] w-full rounded-lg bg-inkbtn px-5 py-2.5 font-semibold text-inkbtn-ink">
        {{ t('Desbloquear Cofre') }}
      </button>
    </form>
    <form v-else-if="locked" class="space-y-3" @submit.prevent="handleUnlock">
      <p class="text-sm text-muted">{{ t('Sessão bloqueada. Introduz o PIN.') }}</p>
      <label class="block text-sm font-medium text-ink" for="unlock-pin">{{ t('PIN') }}</label>
      <input id="unlock-pin" v-model="pin" type="password" inputmode="numeric" autocomplete="current-password"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <button type="submit" class="min-h-[44px] w-full rounded-lg bg-inkbtn px-5 py-2.5 font-semibold text-inkbtn-ink">
        {{ t('Desbloquear') }}
      </button>
    </form>
    <form v-else class="space-y-3" @submit.prevent="handlePair">
      <p class="text-sm text-muted">
        {{ t('Este dispositivo ainda não está emparelhado. No computador, corre outra vez o instalador/launcher (abre um link válido 60 segundos); com Docker, esse link está nos logs do contentor. Para o telemóvel, gera um código em Mais → Sistema e escreve-o aqui (válido 2 minutos).') }}
      </p>
      <label class="block text-sm font-medium text-ink" for="pair-code">{{ t('Código de emparelhamento') }}</label>
      <input id="pair-code" v-model="pairCode" type="text" autocomplete="one-time-code" autocapitalize="characters"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <button type="submit" class="min-h-[44px] w-full rounded-lg bg-inkbtn px-5 py-2.5 font-semibold text-inkbtn-ink">
        {{ t('Emparelhar dispositivo') }}
      </button>
    </form>
  </main>
</template>
