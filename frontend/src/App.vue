<script setup>
// Imports
import { onMounted, onUnmounted, ref } from 'vue';
import { RouterView } from 'vue-router';
import AppLayout from './components/layout/AppLayout.vue';
import LanguageSwitcher from './components/layout/LanguageSwitcher.vue';
import ReauthModal from './components/layout/ReauthModal.vue';
import UiConfirmModal from './components/ui/UiConfirmModal.vue';
import { authService } from './services/authService.js';
import { vaultService } from './services/vaultService.js';
import { useI18n } from './i18n/index.js';
import { getApiBase, isNativeShell, setApiBase } from './services/runtimeConfig.js';
import { shouldSendActivity } from './utils/activityHeartbeat.js';
const { t } = useI18n();

// Variables
const ready = ref(false);
const authenticated = ref(false);
const locked = ref(false);
const pairCode = ref('');
const nativeShell = isNativeShell();
const serverUrl = ref(getApiBase());
const pin = ref('');
const vaultLocked = ref(false);
const vaultPassphrase = ref('');
const vaultRecoveryKey = ref('');
const errorMessage = ref('');
const unlocking = ref(false);
const pairing = ref(false);
const vaultUnlocking = ref(false);

// Helper Methods
let statusInFlight = false;
let statusPending = false;
async function checkStatus() {
  // Dedupe + sequência: polling/visibility não empilham pedidos nem
  // deixam uma resposta antiga sobrescrever uma mais recente.
  if (statusInFlight) { statusPending = true; return; }
  statusInFlight = true;
  try {
    const status = await authService.status();
    authenticated.value = status.authenticated;
    locked.value = status.locked;
    vaultLocked.value = Boolean(status.vault?.locked);
  } catch {
    // Erro transitório na verificação periódica não deita abaixo uma
    // sessão já mostrada; só o arranque assume não autenticado.
    if (!ready.value) authenticated.value = false;
  } finally {
    ready.value = true;
    statusInFlight = false;
    if (statusPending) { statusPending = false; checkStatus(); }
  }
}
async function handlePair() {
  if (pairing.value) return;
  errorMessage.value = '';
  if (nativeShell && !setApiBase(serverUrl.value)) { errorMessage.value = t('Endereço do servidor inválido. Usa HTTPS (Tailscale) ou http://localhost.'); return; }
  pairing.value = true;
  try {
    await authService.pair(pairCode.value);
    pairCode.value = '';
    await checkStatus();
  } catch (error) { errorMessage.value = error.message; } finally { pairing.value = false; pairCode.value = ''; }
}
async function handleVaultUnlock() {
  if (vaultUnlocking.value) return;
  errorMessage.value = '';
  vaultUnlocking.value = true;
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
  } catch (error) { errorMessage.value = error.message; } finally { vaultUnlocking.value = false; vaultPassphrase.value = ''; vaultRecoveryKey.value = ''; }
}
async function handleUnlock() {
  if (!pin.value || unlocking.value) return;
  errorMessage.value = '';
  unlocking.value = true;
  try {
    await authService.unlock(pin.value);
    pin.value = '';
    await checkStatus();
  } catch (error) {
    pin.value = '';
    errorMessage.value = error.message;
  } finally {
    unlocking.value = false;
  }
}

function onSessionLocked() {
  locked.value = true;
}
function onVisible() {
  if (!document.hidden) checkStatus();
}
function onPageShow(event) {
  // BFCache (botão Voltar): o DOM restaurado pode ter dados de antes do
  // bloqueio — revalidar já; AppLayout desmonta se estiver bloqueado.
  if (event.persisted) checkStatus();
}
// Atividade real (não polling): interação local sem pedidos à API —
// ler, selecionar, scroll — também conta para o auto-lock.
let lastActivityAt = 0;
let lastActivitySentAt = 0;
function onUserActivity() { lastActivityAt = Date.now(); }
async function sendActivityIfNeeded() {
  const now = Date.now();
  if (!shouldSendActivity({
    lastActivityAt, lastSentAt: lastActivitySentAt, now,
    visible: !document.hidden, authenticated: authenticated.value, locked: locked.value
  })) return;
  lastActivitySentAt = lastActivityAt;
  try { await authService.activity(); } catch { /* status a seguir decide */ }
}

// Lifecycle
// Verificação periódica: o auto-lock por inatividade tem de mostrar o
// ecrã do PIN mesmo sem cliques. O /auth/status não conta como
// atividade no servidor, por isso isto não mantém a sessão viva.
let statusTimer = null;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'];
onMounted(() => {
  checkStatus();
  // Heartbeat de atividade antes do status: uso ativo nunca é
  // bloqueado pelo polling; sem interação, nada é enviado e bloqueia.
  statusTimer = setInterval(async () => { await sendActivityIfNeeded(); checkStatus(); }, 30 * 1000);
  for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onUserActivity, { passive: true });
  window.addEventListener('financas:session-locked', onSessionLocked);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onPageShow);
});
onUnmounted(() => {
  clearInterval(statusTimer);
  for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, onUserActivity);
  window.removeEventListener('financas:session-locked', onSessionLocked);
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('pageshow', onPageShow);
});
</script>

<template>
  <ReauthModal />
  <UiConfirmModal />
  <AppLayout v-if="ready && authenticated && !locked && !vaultLocked">
    <RouterView />
  </AppLayout>
  <main v-else-if="!ready" class="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6" aria-busy="true"><p class="text-sm text-muted" role="status">{{ t('A carregar…') }}</p></main>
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
      <input id="vault-unlock-recovery" v-model="vaultRecoveryKey" type="password" autocomplete="off" autocapitalize="characters"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <button type="submit" :disabled="vaultUnlocking" class="min-h-[44px] w-full rounded-lg bg-inkbtn px-5 py-2.5 font-semibold text-inkbtn-ink">
        {{ vaultUnlocking ? t('A desbloquear…') : t('Desbloquear Cofre') }}
      </button>
    </form>
    <!-- Ecrã dedicado: sem navegação nem dados, só o PIN. -->
    <form v-else-if="locked" class="space-y-3" @submit.prevent="handleUnlock">
      <p class="text-sm text-muted">{{ t('Sessão bloqueada. Introduz o PIN.') }}</p>
      <label class="block text-sm font-medium text-ink" for="unlock-pin">{{ t('PIN') }}</label>
      <input id="unlock-pin" v-model="pin" type="password" inputmode="numeric" autocomplete="current-password"
        autofocus :disabled="unlocking" @input="errorMessage = ''"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <button type="submit" :disabled="!pin || unlocking" class="min-h-[44px] w-full rounded-lg bg-inkbtn px-5 py-2.5 font-semibold text-inkbtn-ink">
        {{ unlocking ? t('A desbloquear…') : t('Desbloquear') }}
      </button>
    </form>
    <form v-else class="space-y-3" @submit.prevent="handlePair">
      <p class="text-sm text-muted">
        {{ t('Este dispositivo ainda não está emparelhado. No computador, corre outra vez o instalador/launcher (abre um link válido 60 segundos); com Docker, esse link está nos logs do contentor. Para o telemóvel, gera um código em Mais → Sistema e escreve-o aqui (válido 2 minutos).') }}
      </p>
      <template v-if="nativeShell">
        <label class="block text-sm font-medium text-ink" for="server-url">{{ t('Endereço do servidor') }}</label>
        <input id="server-url" v-model="serverUrl" type="url" inputmode="url" autocomplete="url" placeholder="https://o-teu-pc.ts.net"
          class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      </template>
      <label class="block text-sm font-medium text-ink" for="pair-code">{{ t('Código de emparelhamento') }}</label>
      <input id="pair-code" v-model="pairCode" type="password" autocomplete="one-time-code" autocapitalize="characters"
        class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink" />
      <button type="submit" :disabled="pairing || !pairCode" class="min-h-[44px] w-full rounded-lg bg-inkbtn px-5 py-2.5 font-semibold text-inkbtn-ink">
        {{ pairing ? t('A emparelhar…') : t('Emparelhar dispositivo') }}
      </button>
    </form>
  </main>
</template>
