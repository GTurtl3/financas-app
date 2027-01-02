<script setup>
// Painel de previsão do Planeamento (extraído de PlanningView): só apresentação;
// as ações (horizonte, marcar paga, editar) são emitidas para a vista tratar.
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { CalendarClock, AlertTriangle } from 'lucide-vue-next';
import { formatCents, formatSignedCents, formatDatePt, maskSensitiveText } from '../../utils/formatters.js';
import UiButton from '../ui/UiButton.vue';
import UiMetricCard from '../ui/UiMetricCard.vue';
import UiSegmentedControl from '../ui/UiSegmentedControl.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiCard from '../ui/UiCard.vue';

defineProps({
  forecast: { type: Object, required: true },
  horizonDays: { type: Number, required: true }
});
const emit = defineEmits(['horizon', 'mark-paid', 'edit-bill', 'edit-recurring']);
</script>

<template>
  <section class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-xs font-medium text-muted">{{ t('Horizonte:') }}</span>
      <UiSegmentedControl variant="ink" :model-value="horizonDays"
        :options="[30, 90].map((days) => ({ value: days, label: t('{0} dias', [days]) }))"
        :aria-label="t('Horizonte da previsão')" @update:model-value="emit('horizon', $event)" />
    </div>

    <p class="text-sm text-muted">{{ t('Âmbito: todas as contas ativas · de {0} a {1} ({2} dias), só faturas pendentes e recorrentes ativos.', [formatDatePt(forecast.from), formatDatePt(forecast.to), forecast.days]) }}</p>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <UiMetricCard :padded="false" class="p-4" title-class="normal-case tracking-normal"
        value-class="text-xl tracking-normal" :title="t('Saldo atual (todas as contas)')"
        :value="formatCents(forecast.start_balance)" :subtitle="t('em {0}', [formatDatePt(forecast.from)])" />
      <UiMetricCard :padded="false" class="p-4" title-class="normal-case tracking-normal"
        value-class="text-xl tracking-normal" :title="t('Saldo mínimo previsto')"
        :value="formatCents(forecast.min_balance)"
        :tone="forecast.min_balance < 0 ? 'negative' : 'neutral'"
        :subtitle="t('em {0}', [formatDatePt(forecast.min_balance_date)])" />
      <UiMetricCard :padded="false" class="p-4" title-class="normal-case tracking-normal"
        value-class="text-xl tracking-normal" :title="t('Saldo no fim do horizonte')"
        :value="formatCents(forecast.end_balance)"
        :subtitle="t('até') + ' ' + formatDatePt(forecast.to)" />
    </div>

    <div v-if="forecast.alerts.length" class="space-y-2">
      <UiAlert variant="warning" v-for="(alert, i) in forecast.alerts"
        :key="i" class="flex items-center gap-2 p-3 text-sm">
        <AlertTriangle class="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>{{ alert.name }}</strong> — {{ formatSignedCents(alert.amount) }}
          {{ t('em {0}', [formatDatePt(alert.due_date)]) }}
          <template v-if="alert.type === 'OVERDUE'">{{ t('(em atraso)') }}</template>
          <template v-else-if="alert.type === 'DUE_SOON'">{{ t('(vence em ≤7 dias)') }}</template>
        </span>
        <span v-if="alert.bill_id" class="ml-auto flex shrink-0 gap-2">
          <UiButton variant="ghost" class="min-h-[44px] rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong" :aria-label="t('Marcar fatura {0} como paga', [alert.name])" @click="emit('mark-paid', alert.bill_id, alert.name)">{{ t('Marcar paga') }}</UiButton>
          <UiButton class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink-2" :aria-label="t('Editar fatura {0}', [alert.name])" @click="emit('edit-bill', alert.bill_id)">{{ t('Editar') }}</UiButton>
        </span>
        <UiButton v-else-if="alert.recurring_id" class="ml-auto min-h-[44px] shrink-0 rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink-2" :aria-label="t('Editar recorrente {0}', [alert.name])" @click="emit('edit-recurring', alert.recurring_id)">{{ t('Editar recorrente') }}</UiButton>
      </UiAlert>
    </div>

    <UiCard as="div" :padded="false" class="overflow-hidden">
      <div class="px-5 py-4 border-b border-line flex items-center gap-2">
        <CalendarClock class="h-5 w-5 text-positive" aria-hidden="true" />
        <h2 class="text-base font-semibold text-ink">{{ t('Próximos pagamentos e recebimentos') }}</h2>
      </div>
      <p v-if="forecast.events.length === 0" class="p-6 text-sm text-muted text-center">
{{ t('Nada previsto neste horizonte. Adiciona recorrentes ou faturas nas outras secções.') }} </p>
      <ul v-else class="divide-y divide-line">
        <li
          v-for="(event, i) in forecast.events"
          :key="i"
          class="px-4 sm:px-5 py-3 flex items-start justify-between gap-3"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium text-ink truncate">
              {{ event.name }}
              <UiBadge variant="negative" v-if="event.overdue" class="ml-1 font-semibold">
{{ t('Em atraso') }} </UiBadge>
            </p>
            <p class="text-xs text-muted">
              {{ formatDatePt(event.due_date) }}
              <template v-if="event.account_name"> · {{ event.account_name }}</template>
              <template v-if="event.category_name"> · {{ maskSensitiveText(event.category_name) }}</template>
              <template v-if="event.tag_name"> · #{{ event.tag_name }}</template>
              · {{ event.kind === 'bill' ? t('Fatura') : t('Recorrente') }}
            </p>
          </div>
          <div class="text-right shrink-0">
            <p
              class="text-sm font-semibold tabular-nums"
              :class="event.amount >= 0 ? 'text-positive' : 'text-ink'"
            >
              {{ formatSignedCents(event.amount) }}
            </p>
            <p class="text-xs text-muted tabular-nums">{{ t('saldo previsto {0}', [formatCents(event.projected_balance)]) }}</p>
            <p class="mt-1 flex gap-2">
              <UiButton variant="ghost" v-if="event.kind === 'bill' && event.bill_id" class="min-h-[44px] rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong" :aria-label="t('Marcar fatura {0} como paga', [event.name])" @click="emit('mark-paid', event.bill_id, event.name)">{{ t('Marcar paga') }}</UiButton>
              <UiButton v-if="event.kind === 'bill' && event.bill_id" class="min-h-[44px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2" :aria-label="t('Editar fatura {0}', [event.name])" @click="emit('edit-bill', event.bill_id)">{{ t('Editar') }}</UiButton>
              <UiButton v-if="event.kind !== 'bill' && event.recurring_id" class="min-h-[44px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2" :aria-label="t('Editar recorrente {0}', [event.name])" @click="emit('edit-recurring', event.recurring_id)">{{ t('Editar recorrente') }}</UiButton>
            </p>
          </div>
        </li>
      </ul>
    </UiCard>
  </section>
</template>
