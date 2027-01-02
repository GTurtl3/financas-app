<script setup>
// Botão global de privacidade: mascara montantes/descrições (sem blur).
import { Eye, EyeOff } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { usePrivacyMode } from '../../composables/usePrivacyMode.ts';
const { t } = useI18n();
defineProps({ onDark: { type: Boolean, default: false }, iconOnly: { type: Boolean, default: false } });
const { privacyMasked, togglePrivacyMasked } = usePrivacyMode();
</script>

<template>
  <button type="button" class="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium" :class="onDark ? 'text-sidebar-ink hover:bg-sidebar-hover' : 'text-ink hover:bg-surface-2'"
    :aria-pressed="privacyMasked"
    :aria-label="privacyMasked ? t('Mostrar montantes') : t('Ocultar montantes e descrições (não bloqueia a sessão)')"
    :title="privacyMasked ? t('Mostrar montantes') : t('Ocultar montantes e descrições (não bloqueia a sessão)')"
    @click="togglePrivacyMasked">
    <EyeOff v-if="privacyMasked" class="h-5 w-5" aria-hidden="true" />
    <Eye v-else class="h-5 w-5" aria-hidden="true" />
    <span v-if="!iconOnly" class="hidden xl:inline">{{ privacyMasked ? t('Mostrar') : t('Privacidade') }}</span>
  </button>
</template>
