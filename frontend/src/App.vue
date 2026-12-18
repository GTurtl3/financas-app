<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { RouterView } from 'vue-router';
import AppLayout from './components/layout/AppLayout.vue';
import { authService } from './services/authService.js';
import { useI18n } from './i18n/index.js';
const { t } = useI18n();

// Variables
const ready = ref(false);
const authenticated = ref(false);
const locked = ref(false);
const pairCode = ref('');
const pin = ref('');
const errorMessage = ref('');

// Helper Methods
async function checkStatus() {
  try {
    const status = await authService.status();
    authenticated.value = status.authenticated;
    locked.value = status.locked;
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
  <AppLayout v-if="ready && authenticated && !locked">
    <RouterView />
  </AppLayout>
  <main v-else-if="ready" class="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
    <h1 class="text-2xl font-bold text-ink">{{ t('Finanças Pessoais') }}</h1>
    <div v-if="errorMessage" role="alert" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative">
      {{ errorMessage }}
    </div>
    <form v-if="locked" class="space-y-3" @submit.prevent="handleUnlock">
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
        {{ t('Este dispositivo ainda não está emparelhado. No computador, abre a app pelo launcher; para o telemóvel, gera um código de emparelhamento no Centro de Manutenção e escreve-o aqui (válido 2 minutos).') }}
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
