<script setup>
// Botão global de privacidade: desfoca montantes e gráficos.
import { Eye, EyeOff } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { usePrivacyMode } from '../../composables/usePrivacyMode.js';
const { t } = useI18n();
const { privacyBlur, togglePrivacyBlur } = usePrivacyMode();
</script>

<template>
  <button type="button" class="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-ink hover:bg-surface-2"
    :aria-pressed="privacyBlur"
    :aria-label="privacyBlur ? t('Mostrar montantes') : t('Ocultar montantes (só visual; não bloqueia a sessão)')"
    :title="privacyBlur ? t('Mostrar montantes') : t('Ocultar montantes (só visual; não bloqueia a sessão)')"
    @click="togglePrivacyBlur">
    <EyeOff v-if="privacyBlur" class="h-5 w-5" aria-hidden="true" />
    <Eye v-else class="h-5 w-5" aria-hidden="true" />
    <span class="hidden xl:inline">{{ privacyBlur ? t('Mostrar') : t('Privacidade') }}</span>
  </button>
</template>
