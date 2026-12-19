<script setup>
// Imports
import { ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { useModalFocus } from '../../composables/useModalFocus.js';
import { cancelReauth, reauthState, submitReauthPin } from '../../services/reauthService.js';
const { t } = useI18n();

// Variables
const pin = ref('');
const pinInput = ref(null);
const { dialogRef, titleId } = useModalFocus(() => reauthState.open, cancelReauth);

// Lifecycle
watch(() => reauthState.open, (open) => { if (open) pin.value = ''; });
watch(() => reauthState.errorMessage, (message) => {
  if (message) {
    pin.value = '';
    pinInput.value?.focus({ preventScroll: true });
  }
});

// Main Logic
function handleSubmit() {
  if (!pin.value || reauthState.busy) return;
  submitReauthPin(pin.value);
  pin.value = '';
}
</script>

<template>
  <div v-if="reauthState.open" class="fixed inset-0 z-[80] flex items-center justify-center bg-overlay/60 p-4">
    <div
      ref="dialogRef"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      :aria-describedby="reauthState.errorMessage ? `${titleId}-description ${titleId}-error` : `${titleId}-description`"
      class="w-full max-w-sm rounded-2xl bg-surface p-6 shadow-xl max-h-[90dvh] overflow-y-auto space-y-4"
    >
      <div>
        <h2 :id="titleId" class="text-lg font-bold text-ink">{{ t('Confirmar com PIN') }}</h2>
        <p :id="`${titleId}-description`" class="mt-1 text-sm text-muted">
          {{ t('Esta operação é sensível. Introduz o teu PIN para continuar.') }}
        </p>
      </div>

      <div
        v-if="reauthState.errorMessage"
        :id="`${titleId}-error`"
        class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative"
        role="alert"
      >
        {{ reauthState.errorMessage }}
      </div>

      <form class="space-y-4" @submit.prevent="handleSubmit">
        <div>
          <label :for="`${titleId}-pin`" class="block text-sm font-medium text-ink mb-1">{{ t('PIN') }}</label>
          <input
            :id="`${titleId}-pin`"
            ref="pinInput"
            v-model="pin"
            data-autofocus
            type="password"
            inputmode="numeric"
            autocomplete="current-password"
            pattern="[0-9]{4,8}"
            minlength="4"
            maxlength="8"
            required
            :readonly="reauthState.busy"
            class="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-ink"
          />
        </div>
        <div class="flex justify-end gap-2">
          <button
            type="button"
            class="min-h-[44px] rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2 disabled:opacity-50"
            :disabled="reauthState.busy"
            @click="cancelReauth"
          >
            {{ t('Cancelar') }}
          </button>
          <button
            type="submit"
            class="min-h-[44px] rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-ink disabled:opacity-50"
            :disabled="reauthState.busy || !pin"
          >
            {{ reauthState.busy ? t('A confirmar…') : t('Confirmar') }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
