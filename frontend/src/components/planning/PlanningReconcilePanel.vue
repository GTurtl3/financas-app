<script setup>
// Painel de reconciliação do Planeamento (extraído de PlanningView): só
// apresentação; confirmar o match é emitido para a vista tratar.
import { useI18n } from '../../i18n/index.js';
import { formatLocaleNumber, formatSignedCents, formatDatePt, maskSensitiveText } from '../../utils/formatters.js';
import UiButton from '../ui/UiButton.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiCard from '../ui/UiCard.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';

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
    <UiEmptyState v-if="suggestions.length === 0" :title="t('Sem sugestões de reconciliação de momento.')" />
    <UiCard as="div" :padded="false" v-for="(suggestion, i) in suggestions"
      :key="i" class="p-4 space-y-3">
      <p class="text-sm font-semibold text-ink">
        {{ suggestion.expected.name }}
        <span class="font-normal text-muted">
          — {{ formatSignedCents(suggestion.expected.amount) }} · {{ formatDatePt(suggestion.expected.due_date) }}
          · {{ suggestion.expected.kind === 'bill' ? t('Fatura') : t('Recorrente') }}
        </span>
        <UiBadge variant="warning" v-if="suggestion.ambiguous" class="ml-1 font-semibold">
{{ t('Ambíguo — confirma o certo') }} </UiBadge>
      </p>
      <ul class="space-y-2">
        <li
          v-for="match in suggestion.matches"
          :key="match.transaction.id"
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2"
        >
          <span class="text-sm text-ink-2">
            {{ maskSensitiveText(match.transaction.description) }}
            <span class="text-muted">
              · {{ formatDatePt(match.transaction.date) }} · {{ formatSignedCents(match.transaction.amount) }}
{{ t('· confiança') }} {{ formatLocaleNumber(match.score, 2) }}
            </span>
          </span>
          <UiButton variant="primary"
           
            class="min-h-[44px] rounded-lg bg-primary px-3 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
            :disabled="busyKeys.has(`confirm-match:${suggestion.expected.kind}:${suggestion.expected.id}:${match.transaction.id}`)" :aria-label="t('Confirmar match de {0} com {1}', [suggestion.expected.name, maskSensitiveText(match.transaction.description)])"
            @click="emit('confirm-match', suggestion, match)"
          >
{{ t('Confirmar match') }} </UiButton>
        </li>
      </ul>
    </UiCard>
  </section>
</template>
