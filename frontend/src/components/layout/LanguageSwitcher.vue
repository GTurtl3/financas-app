<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';

// Variables
const { t, locale, setLocale, LOCALES } = useI18n();
</script>

<template>
  <label class="flex items-center gap-2 text-sm">
    <span class="sr-only">{{ t(t('Idioma')) }}</span>
    <select
      :value="locale"
      :aria-label="t(t('Idioma'))"
      class="min-h-11 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
      @change="setLocale($event.target.value)"
    >
      <option v-for="option in LOCALES" :key="option.id" :value="option.id">
        {{ option.id === 'pt' ? 'PT' : 'EN' }}
      </option>
    </select>
  </label>
</template>
