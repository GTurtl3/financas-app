<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';

// Variables
const { t, locale, setLocale, LOCALES } = useI18n();
defineProps({ compact: { type: Boolean, default: false } });
</script>

<template>
  <div class="inline-flex max-w-full flex-wrap items-center gap-2 px-1" role="group" :aria-label="t('Idioma')">
    <span v-if="!compact" class="whitespace-nowrap text-sm font-semibold text-current" aria-hidden="true">{{ t('Idioma') }}</span>
    <span class="inline-flex shrink-0 overflow-hidden rounded-lg border border-line-strong bg-surface" :class="compact ? 'flex-col' : ''">
      <button
        v-for="option in LOCALES"
        :key="option.id"
        type="button"
        class="min-h-11 min-w-11 px-3 text-sm font-bold"
        :class="locale === option.id ? 'bg-primary text-primary-ink' : 'bg-surface text-ink hover:bg-surface-2'"
        :aria-pressed="locale === option.id"
        :aria-label="option.label"
        :lang="option.intl"
        @click="setLocale(option.id)"
      >
        {{ option.id === 'pt' ? 'PT' : 'EN' }}
      </button>
    </span>
  </div>
</template>
