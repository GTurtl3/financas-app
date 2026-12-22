<script setup>
// Painel de reconciliação do Planeamento (extraído de PlanningView): só
// apresentação; confirmar o match é emitido para a vista tratar.
import { useI18n } from '../../i18n/index.js';
import { formatLocaleNumber, formatSignedCents, formatDatePt } from '../../utils/formatters.js';

const { t } = useI18n();
defineProps({
  suggestions: { type: Array, default: () => [] },
  busyKeys: { type: Object, default: () => new Set() }
});
const emit = defineEmits(['confirm-match']);
</script>

<template>
  <section class="space-y-4">
    <p class="text-sm text-muted">
{{ t('Matches prováveis entre faturas/recorrentes e movimentos importados (valor ±1%, ±5 dias, descrição). Nada é aplicado sem confirmares.') }} </p>
    <p v-if="suggestions.length === 0" class="bg-surface rounded-xl border border-line p-6 text-sm text-muted text-center">
{{ t('Sem sugestões de reconciliação de momento.') }} </p>
    <div
      v-for="(suggestion, i) in suggestions"
      :key="i"
      class="bg-surface rounded-xl border border-line p-4 shadow-sm space-y-3"
    >
      <p class="text-sm font-semibold text-ink">
        {{ suggestion.expected.name }}
        <span class="font-normal text-muted">
          — {{ formatSignedCents(suggestion.expected.amount) }} · {{ formatDatePt(suggestion.expected.due_date) }}
          · {{ suggestion.expected.kind === 'bill' ? t('Fatura') : t('Recorrente') }}
        </span>
        <span v-if="suggestion.ambiguous" class="ml-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-ink">
{{ t('Ambíguo — confirma o certo') }} </span>
      </p>
      <ul class="space-y-2">
        <li
          v-for="match in suggestion.matches"
          :key="match.transaction.id"
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2"
        >
          <span class="text-sm text-ink-2">
            {{ match.transaction.description }}
            <span class="text-muted">
              · {{ formatDatePt(match.transaction.date) }} · {{ formatSignedCents(match.transaction.amount) }}
{{ t('· confiança') }} {{ formatLocaleNumber(match.score, 2) }}
            </span>
          </span>
          <button
            type="button"
            class="min-h-[44px] rounded-lg bg-primary px-3 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
            :disabled="busyKeys.has(`confirm-match:${suggestion.expected.kind}:${suggestion.expected.id}:${match.transaction.id}`)" :aria-label="t('Confirmar match de {0} com {1}', [suggestion.expected.name, match.transaction.description])"
            @click="emit('confirm-match', suggestion, match)"
          >
{{ t('Confirmar match') }} </button>
        </li>
      </ul>
    </div>
  </section>
</template>
