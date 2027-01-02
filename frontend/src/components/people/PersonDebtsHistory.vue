<script setup>
// Dívidas e histórico de acertos do perfil (extraído de
// PersonDetailPanel): paginação local; ações emitidas para a vista.
import { computed, ref, watch } from 'vue';
import { Trash2 } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatCents, formatDatePt, maskSensitiveText } from '../../utils/formatters.js';
import UiButton from '../ui/UiButton.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiCard from '../ui/UiCard.vue';

const { t } = useI18n();
const props = defineProps({
  person: { type: Object, required: true },
  isEntity: { type: Boolean, default: false }
});
const emit = defineEmits(['new-debt', 'new-settlement', 'settle-debt', 'delete-debt', 'delete-settlement']);
const debtLimit = ref(20);
const settlementLimit = ref(20);
watch(() => props.person.id, () => { debtLimit.value = 20; settlementLimit.value = 20; });
const statusBadge = {
  OPEN: 'bg-negative-soft text-negative border-negative-line',
  PARTIAL: 'bg-warning-soft text-warning-ink border-warning-line',
  SETTLED: 'bg-positive-soft text-positive border-positive-line'
};
const statusLabel = { OPEN: 'Em aberto', PARTIAL: 'Parcial', SETTLED: 'Liquidada' };
const visibleDebts = computed(() => [...(props.person.debts || [])]
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, debtLimit.value));
const visibleSettlements = computed(() => [...(props.person.settlements || [])]
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, settlementLimit.value));
</script>

<template>
  <div class="space-y-5">
    <UiCard as="div" :padded="false" class="overflow-hidden">
      <div class="px-5 py-3.5 border-b border-line flex items-center justify-between">
        <h3 class="text-sm font-semibold text-ink">{{ t('Dívidas & Divisões (') }}{{ person.debts.length }})</h3>
        <div v-if="isEntity" class="flex gap-2">
          <UiButton variant="ghost" class="px-0 py-0 text-xs font-medium text-accent hover:underline" @click="emit('new-debt')">
  {{ t('+ Dívida') }} </UiButton>
          <UiButton variant="ghost" class="px-0 py-0 text-xs font-medium text-positive hover:underline" @click="emit('new-settlement')">
  {{ t('+ Acerto') }} </UiButton>
        </div>
      </div>

      <div v-if="person.debts.length === 0" class="p-5 text-sm text-muted text-center">
  {{ t('Sem dívidas registadas com') }} {{ person.name }}.
      </div>

      <div v-else class="divide-y divide-line">
        <div v-for="debt in visibleDebts" :key="debt.id" class="px-5 py-3 flex items-center justify-between gap-4 text-sm">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <p class="font-medium text-ink truncate">{{ maskSensitiveText(debt.description) }}</p>
              <UiBadge variant="neutral" :class="statusBadge[debt.status]">
                {{ t(statusLabel[debt.status]) }}
              </UiBadge>
            </div>
            <p class="text-xs text-muted mt-0.5">
              {{ formatDatePt(debt.date) }} ·
              {{ debt.direction === 'OWED_TO_ME' ? t('Deve-me') : t('Eu devo') }} ·
              {{ debt.transaction_id ? t('Divisão bancária') : t('Avulsa') }}
              <span v-if="debt.settled_amount > 0"> {{ t('· Acertado:') }} {{ formatCents(debt.settled_amount) }}</span>
            </p>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <span class="font-semibold text-ink">{{ formatCents(debt.amount) }}</span>
            <UiButton variant="ghost"
              v-if="debt.status !== 'SETTLED'"
             
              class="rounded-md bg-positive-soft border border-positive-line px-2.5 py-1 text-xs font-medium text-positive hover:bg-positive-soft"
              @click="emit('settle-debt', debt)"
            >
  {{ t('Acertar') }} </UiButton>
            <UiButton variant="icon" :aria-label="t('Eliminar dívida {0}', [maskSensitiveText(debt.description)])"
             
              class="p-1 text-muted hover:text-negative"
              :title="t('Eliminar dívida')"
              @click="emit('delete-debt', debt)"
            >
              <Trash2 class="w-4 h-4" />
            </UiButton>
          </div>
        </div>
        <div v-if="person.debts.length > visibleDebts.length" class="px-5 py-3">
          <UiButton class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="debtLimit += 20">{{ t('Mostrar mais dívidas') }}</UiButton>
        </div>
      </div>
    </UiCard>

    <UiCard as="div" :padded="false" class="overflow-hidden">
      <div class="px-5 py-3.5 border-b border-line">
        <h3 class="text-sm font-semibold text-ink">{{ t('Histórico de Acertos (') }}{{ person.settlements.length }})</h3>
      </div>

      <div v-if="person.settlements.length === 0" class="p-5 text-sm text-muted text-center">
  {{ t('Ainda não existem acertos registados.') }} </div>

      <div v-else class="divide-y divide-line">
        <div v-for="st in visibleSettlements" :key="st.id" class="px-5 py-3 flex items-center justify-between gap-4 text-sm">
          <div class="min-w-0">
            <p class="font-medium text-ink">
              {{ st.direction === 'PAID_ME' ? t('{0} pagou-me', [person.name]) : t('Paguei a {0}', [person.name]) }}
              <span class="text-xs font-normal text-muted">
                ({{ st.payment_method === 'BANK_TRANSFER' ? t('Transferência') : t('Dinheiro') }})
              </span>
            </p>
            <p class="text-xs text-muted mt-0.5">
              {{ formatDatePt(st.date) }}
              <span v-if="maskSensitiveText(st.debt_description)"> {{ t('· Dívida:') }} {{ maskSensitiveText(st.debt_description) }}</span>
              <span v-else> {{ t('· Saldo global') }}</span>
              <span v-if="maskSensitiveText(st.transaction_description)"> · {{ maskSensitiveText(st.account_name) }}: {{ maskSensitiveText(st.transaction_description) }}</span>
            </p>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <span class="font-semibold" :class="st.direction === 'PAID_ME' ? 'text-positive' : 'text-accent'">
              {{ formatCents(st.amount) }}
            </span>
            <UiButton variant="icon" :aria-label="t('Desfazer acerto de {0} em {1}', [formatCents(st.amount), formatDatePt(st.date)])"
             
              class="p-1 text-muted hover:text-negative"
              :title="t('Desfazer acerto')"
              @click="emit('delete-settlement', st)"
            >
              <Trash2 class="w-4 h-4" />
            </UiButton>
          </div>
        </div>
        <div v-if="person.settlements.length > visibleSettlements.length" class="px-5 py-3">
          <UiButton class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="settlementLimit += 20">{{ t('Mostrar mais acertos') }}</UiButton>
        </div>
      </div>
    </UiCard>
  </div>
</template>
