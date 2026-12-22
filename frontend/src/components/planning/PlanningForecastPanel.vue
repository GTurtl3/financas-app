<script setup>
// Painel de previsão do Planeamento (extraído de PlanningView): só apresentação;
// as ações (horizonte, marcar paga, editar) são emitidas para a vista tratar.
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { CalendarClock, AlertTriangle } from 'lucide-vue-next';
import { formatCents, formatSignedCents, formatDatePt } from '../../utils/formatters.js';

defineProps({
  forecast: { type: Object, required: true },
  horizonDays: { type: Number, required: true }
});
const emit = defineEmits(['horizon', 'mark-paid', 'edit-bill', 'edit-recurring']);
</script>

<template>
  <section class="space-y-4">
    <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('Horizonte da previsão')">
      <span class="text-xs font-medium text-muted">{{ t('Horizonte:') }}</span>
      <button
        v-for="days in [30, 90]"
        :key="days"
        type="button"
        :aria-pressed="horizonDays === days"
        class="min-h-[40px] rounded-lg px-3 text-xs font-semibold"
        :class="horizonDays === days
          ? 'bg-inkbtn text-inkbtn-ink'
          : 'bg-surface border border-line text-ink-2 hover:bg-surface-2'"
        @click="emit('horizon', days)"
      >
        {{ t('{0} dias', [days]) }}
      </button>
    </div>

    <p class="text-sm text-muted">{{ t('Âmbito: todas as contas ativas · de {0} a {1} ({2} dias), só faturas pendentes e recorrentes ativos.', [formatDatePt(forecast.from), formatDatePt(forecast.to), forecast.days]) }}</p>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div class="bg-surface rounded-xl border border-line p-4 shadow-sm">
        <p class="text-xs font-medium text-muted">{{ t('Saldo atual (todas as contas)') }}</p>
        <p class="mt-1 text-xl font-bold text-ink tabular-nums">{{ formatCents(forecast.start_balance) }}</p>
      </div>
      <div class="bg-surface rounded-xl border border-line p-4 shadow-sm">
        <p class="text-xs font-medium text-muted">{{ t('Saldo mínimo previsto') }}</p>
        <p
          class="mt-1 text-xl font-bold tabular-nums"
          :class="forecast.min_balance < 0 ? 'text-negative' : 'text-ink'"
        >
          {{ formatCents(forecast.min_balance) }}
        </p>
        <p class="text-xs text-muted">{{ t('em {0}', [formatDatePt(forecast.min_balance_date)]) }}</p>
      </div>
      <div class="bg-surface rounded-xl border border-line p-4 shadow-sm">
        <p class="text-xs font-medium text-muted">{{ t('Saldo no fim do horizonte') }}</p>
        <p class="mt-1 text-xl font-bold text-ink tabular-nums">{{ formatCents(forecast.end_balance) }}</p>
        <p class="text-xs text-muted">{{ t('até') }} {{ formatDatePt(forecast.to) }}</p>
      </div>
    </div>

    <div v-if="forecast.alerts.length" class="space-y-2">
      <div
        v-for="(alert, i) in forecast.alerts"
        :key="i"
        class="flex items-center gap-2 rounded-lg border border-warning-line bg-warning-soft p-3 text-sm text-warning-ink"
        role="alert"
      >
        <AlertTriangle class="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>{{ alert.name }}</strong> — {{ formatSignedCents(alert.amount) }}
          {{ t('em {0}', [formatDatePt(alert.due_date)]) }}
          <template v-if="alert.type === 'OVERDUE'">{{ t('(em atraso)') }}</template>
          <template v-else-if="alert.type === 'DUE_SOON'">{{ t('(vence em ≤7 dias)') }}</template>
        </span>
        <span v-if="alert.bill_id" class="ml-auto flex shrink-0 gap-2">
          <button type="button" class="min-h-[40px] rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong" :aria-label="t('Marcar fatura {0} como paga', [alert.name])" @click="emit('mark-paid', alert.bill_id, alert.name)">{{ t('Marcar paga') }}</button>
          <button type="button" class="min-h-[40px] rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink-2" :aria-label="t('Editar fatura {0}', [alert.name])" @click="emit('edit-bill', alert.bill_id)">{{ t('Editar') }}</button>
        </span>
        <button v-else-if="alert.recurring_id" type="button" class="ml-auto min-h-[40px] shrink-0 rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink-2" :aria-label="t('Editar recorrente {0}', [alert.name])" @click="emit('edit-recurring', alert.recurring_id)">{{ t('Editar recorrente') }}</button>
      </div>
    </div>

    <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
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
              <span v-if="event.overdue" class="ml-1 rounded-full bg-negative-soft px-2 py-0.5 text-xs font-semibold text-negative">
{{ t('Em atraso') }} </span>
            </p>
            <p class="text-xs text-muted">
              {{ formatDatePt(event.due_date) }}
              <template v-if="event.account_name"> · {{ event.account_name }}</template>
              <template v-if="event.category_name"> · {{ event.category_name }}</template>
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
              <button v-if="event.kind === 'bill' && event.bill_id" type="button" class="min-h-[40px] rounded-lg bg-positive-soft px-2.5 text-xs font-semibold text-positive-strong" :aria-label="t('Marcar fatura {0} como paga', [event.name])" @click="emit('mark-paid', event.bill_id, event.name)">{{ t('Marcar paga') }}</button>
              <button v-if="event.kind === 'bill' && event.bill_id" type="button" class="min-h-[40px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2" :aria-label="t('Editar fatura {0}', [event.name])" @click="emit('edit-bill', event.bill_id)">{{ t('Editar') }}</button>
              <button v-if="event.kind !== 'bill' && event.recurring_id" type="button" class="min-h-[40px] rounded-lg border border-line-strong px-2.5 text-xs text-ink-2" :aria-label="t('Editar recorrente {0}', [event.name])" @click="emit('edit-recurring', event.recurring_id)">{{ t('Editar recorrente') }}</button>
            </p>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
