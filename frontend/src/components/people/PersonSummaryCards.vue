<script setup>
// Cartões de resumo do perfil (extraído de PersonDetailPanel): entidade
// (gasto/recebido/balanço) ou pessoa (saldos de dívidas), desde sempre.
import { computed } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { formatCents } from '../../utils/formatters.js';
import UiMetricCard from '../ui/UiMetricCard.vue';

const { t } = useI18n();
const props = defineProps({
  person: { type: Object, required: true },
  isEntity: { type: Boolean, default: false }
});
const balanceLabel = computed(() => {
  if (props.person.net_balance > 0) return t('Deve-te no total');
  if (props.person.net_balance < 0) return t('Tu deves no total');
  return t('Contas liquidadas');
});
</script>

<template>
  <!-- Cartões de Resumo: ENTIDADE (valores desde sempre) -->
  <div v-if="isEntity && person.activity_summary" class="grid grid-cols-2 sm:grid-cols-4 gap-3">
    <UiMetricCard :padded="false" class="p-3.5" value-class="text-lg tracking-normal"
      :title="t('Total Gasto')" tone="negative" :subtitle="t('Desde sempre')"
      :value="formatCents(person.activity_summary.total_spent)" />
    <UiMetricCard :padded="false" class="p-3.5" value-class="text-lg tracking-normal"
      :title="t('Total Recebido')" tone="positive" :subtitle="t('Desde sempre')"
      :value="formatCents(person.activity_summary.total_received)" />
    <UiMetricCard :padded="false" class="p-3.5" value-class="text-lg tracking-normal"
      :title="t('Balanço Líquido')" :subtitle="t('Desde sempre')"
      :tone="person.activity_summary.net_flow >= 0 ? 'positive' : 'neutral'"
      :value="formatCents(person.activity_summary.net_flow)" />
    <UiMetricCard :padded="false" class="p-3.5" value-class="text-lg tracking-normal"
      :title="t('N.º de Movimentos')" :subtitle="t('Desde sempre')"
      :value="String(person.activity_summary.transaction_count)" />
  </div>

  <!-- Cartões de Resumo: PESSOA (valores desde sempre) -->
  <template v-else>
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
      <UiMetricCard :padded="false" class="p-3.5" value-class="text-lg tracking-normal"
        :title="balanceLabel" :subtitle="t('Desde sempre')"
        :tone="person.net_balance > 0 ? 'positive' : person.net_balance < 0 ? 'negative' : 'neutral'"
        :value="formatCents(Math.abs(person.net_balance))" />
      <UiMetricCard :padded="false" class="p-3.5" value-class="text-base tracking-normal"
        :title="t('Devem-me')" :subtitle="t('Desde sempre')"
        :value="formatCents(person.owed_to_me_total)" />
      <UiMetricCard :padded="false" class="p-3.5" value-class="text-base tracking-normal"
        :title="t('Já me pagaram')" tone="positive" :subtitle="t('Desde sempre')"
        :value="formatCents(person.paid_me_total)" />
      <UiMetricCard :padded="false" class="p-3.5" value-class="text-base tracking-normal"
        :title="t('Eu devo')" :subtitle="t('Desde sempre')"
        :value="formatCents(person.i_owe_total)" />
      <UiMetricCard :padded="false" class="p-3.5" value-class="text-base tracking-normal"
        :title="t('Já paguei')" tone="accent" :subtitle="t('Desde sempre')"
        :value="formatCents(person.i_paid_total)" />
    </div>

    <div
      v-if="person.activity_summary && person.activity_summary.transaction_count > 0"
      class="bg-surface-2 rounded-xl border border-line px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2"
    >
      <span>
        <strong>{{ t('Atividade direta (') }}{{ person.activity_summary.transaction_count }} {{ t('mov.):') }}</strong>
{{ t('Gasto') }} {{ formatCents(person.activity_summary.total_spent) }} {{ t('· Recebido') }} {{ formatCents(person.activity_summary.total_received) }}
      </span>
      <span class="font-semibold text-ink">
{{ t('Fluxo líquido:') }} {{ formatCents(person.activity_summary.net_flow) }}
      </span>
    </div>
  </template>
</template>
