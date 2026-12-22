<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, ref, watch } from 'vue';
import { Pencil, Trash2, PlusCircle, CheckCircle2, Link2, Unlink, ChevronDown, ChevronUp } from 'lucide-vue-next';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';
import SuggestedMatchesCard from './SuggestedMatchesCard.vue';
import SortableTh from '../SortableTh.vue';
import { useSortable } from '../../composables/useSortable.js';

// Props & Emits
const props = defineProps({
  person: { type: Object, required: true },
  suggestionsBusy: { type: Boolean, default: false }
});
const emit = defineEmits([
  'edit-person',
  'delete-person',
  'open-link-transactions',
  'edit-transaction',
  'unlink-transaction',
  'new-debt',
  'new-settlement',
  'settle-debt',
  'accept-suggestion',
  'accept-bulk-suggestions',
  'delete-debt',
  'delete-settlement'
]);

// Variables
const showEntityDebts = ref(false);
const txQuery = ref('');
const txLimit = ref(25);
const debtLimit = ref(20);
const settlementLimit = ref(20);
watch(() => props.person.id, () => { txQuery.value = ''; txLimit.value = 25; debtLimit.value = 20; settlementLimit.value = 20; });
const { sortKey, sortDir, toggleSort, sortedRows: sortedTransactions } = useSortable({
  key: 'person-detail-transactions',
  rows: () => {
    const needle = txQuery.value.trim().toLowerCase();
    const list = props.person.linked_transactions ?? [];
    return needle ? list.filter((tx) => `${tx.description} ${tx.account_name || ''} ${tx.category_name || ''}`.toLowerCase().includes(needle)) : list;
  },
  columns: {
    date: { defaultDir: 'desc' }, description: {}, account_name: {},
    category_name: { get: (tx) => tx.category_name || null }, type: {},
    amount: { defaultDir: 'desc' }
  },
  defaultSort: { key: 'date', dir: 'desc' }
});

const statusBadge = {
  OPEN: 'bg-negative-soft text-negative border-negative-line',
  PARTIAL: 'bg-warning-soft text-warning-ink border-warning-line',
  SETTLED: 'bg-positive-soft text-positive border-positive-line'
};

const statusLabel = {
  OPEN: 'Em aberto',
  PARTIAL: 'Parcial',
  SETTLED: 'Liquidada'
};

const isEntity = computed(() => props.person.type === 'ENTITY');

const hasDebtHistory = computed(() =>
  (props.person.debts?.length || 0) > 0 || (props.person.settlements?.length || 0) > 0
);

const shouldDisplayDebtsBlock = computed(() => {
  if (!isEntity.value) return true;
  return hasDebtHistory.value || showEntityDebts.value;
});

const visibleTransactions = computed(() => sortedTransactions.value.slice(0, txLimit.value));
const visibleDebts = computed(() => [...(props.person.debts || [])]
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, debtLimit.value));
const visibleSettlements = computed(() => [...(props.person.settlements || [])]
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, settlementLimit.value));

const balanceLabel = computed(() => {
  if (props.person.net_balance > 0) return t('Deve-te no total');
  if (props.person.net_balance < 0) return t('Tu deves no total');
  return t('Contas liquidadas');
});
</script>

<template>
  <div class="space-y-5">
    <!-- Cabeçalho -->
    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-xl font-bold text-ink">{{ person.name }}</h2>
          <span
            class="px-2 py-0.5 rounded-full text-xs font-semibold border"
            :class="isEntity
              ? 'bg-warning-soft text-warning-ink border-warning-line'
              : 'bg-info-soft text-info-ink border-info-line'"
          >
            {{ isEntity ? t('Entidade') : t('Pessoa') }}
          </span>
          <button :aria-label="t('Editar perfil {0}', [person.name])" type="button" class="min-h-11 min-w-11 p-1 text-muted hover:text-ink-2" :title="t('Editar')" @click="emit('edit-person', person)">
            <Pencil class="w-4 h-4" />
          </button>
          <button :aria-label="t('Eliminar perfil {0}', [person.name])" type="button" class="min-h-11 min-w-11 p-1 text-muted hover:text-negative" :title="t('Eliminar')" @click="emit('delete-person', person)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
        <p v-if="person.match_keywords" class="text-xs text-muted mt-1">
{{ t('Palavras-chave:') }} <span class="font-medium text-ink-2">{{ person.match_keywords }}</span>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="emit('open-link-transactions')"
        >
          <Link2 class="w-4 h-4 text-primary-bright" />
{{ t('Associar Movimentos') }} </button>

        <button
          v-if="!isEntity"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink-2 hover:bg-surface-2"
          @click="emit('new-debt')"
        >
          <PlusCircle class="w-4 h-4 text-accent" />
{{ t('Dívida Avulsa') }} </button>

        <button
          v-if="!isEntity"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover"
          @click="emit('new-settlement')"
        >
          <CheckCircle2 class="w-4 h-4" />
{{ t('Registar Acerto') }} </button>
      </div>
    </div>

    <p class="text-sm text-muted">{{ t('Todos os valores deste perfil são desde sempre (histórico completo).') }}</p>
    <!-- Cartões de Resumo: ENTIDADE -->
    <div v-if="isEntity && person.activity_summary" class="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <div class="bg-surface rounded-xl border border-line p-3.5">
        <p class="text-xs uppercase text-muted">{{ t('Total Gasto') }}</p>
        <p class="text-lg font-bold text-negative mt-1">{{ formatCents(person.activity_summary.total_spent) }}</p>
      </div>
      <div class="bg-surface rounded-xl border border-line p-3.5">
        <p class="text-xs uppercase text-muted">{{ t('Total Recebido') }}</p>
        <p class="text-lg font-bold text-positive mt-1">{{ formatCents(person.activity_summary.total_received) }}</p>
      </div>
      <div class="bg-surface rounded-xl border border-line p-3.5">
        <p class="text-xs uppercase text-muted">{{ t('Balanço Líquido') }}</p>
        <p
          class="text-lg font-bold mt-1"
          :class="person.activity_summary.net_flow >= 0 ? 'text-positive' : 'text-ink'"
        >
          {{ formatCents(person.activity_summary.net_flow) }}
        </p>
      </div>
      <div class="bg-surface rounded-xl border border-line p-3.5">
        <p class="text-xs uppercase text-muted">{{ t('N.º de Movimentos') }}</p>
        <p class="text-lg font-bold text-ink mt-1">{{ person.activity_summary.transaction_count }}</p>
      </div>
    </div>

    <!-- Cartões de Resumo: PESSOA -->
    <template v-else>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div class="bg-surface rounded-xl border border-line p-3.5">
          <p class="text-xs uppercase text-muted">{{ balanceLabel }}</p>
          <p
            class="text-lg font-bold mt-1"
            :class="person.net_balance > 0 ? 'text-positive' : person.net_balance < 0 ? 'text-negative' : 'text-ink-2'"
          >
            {{ formatCents(Math.abs(person.net_balance)) }}
          </p>
        </div>
        <div class="bg-surface rounded-xl border border-line p-3.5">
          <p class="text-xs uppercase text-muted">{{ t('Devem-me') }}</p>
          <p class="text-base font-semibold text-ink mt-1">{{ formatCents(person.owed_to_me_total) }}</p>
        </div>
        <div class="bg-surface rounded-xl border border-line p-3.5">
          <p class="text-xs uppercase text-muted">{{ t('Já me pagaram') }}</p>
          <p class="text-base font-semibold text-positive mt-1">{{ formatCents(person.paid_me_total) }}</p>
        </div>
        <div class="bg-surface rounded-xl border border-line p-3.5">
          <p class="text-xs uppercase text-muted">{{ t('Eu devo') }}</p>
          <p class="text-base font-semibold text-ink mt-1">{{ formatCents(person.i_owe_total) }}</p>
        </div>
        <div class="bg-surface rounded-xl border border-line p-3.5">
          <p class="text-xs uppercase text-muted">{{ t('Já paguei') }}</p>
          <p class="text-base font-semibold text-accent mt-1">{{ formatCents(person.i_paid_total) }}</p>
        </div>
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

    <!-- Movimentos Associados Diretamente -->
    <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
      <div class="px-5 py-3.5 border-b border-line flex items-center justify-between">
        <h3 class="text-sm font-semibold text-ink">
{{ t('Movimentos Associados (') }}{{ person.linked_transactions?.length || 0 }})
        </h3>
        <button
          type="button"
          class="text-xs font-medium text-positive hover:underline"
          @click="emit('open-link-transactions')"
        >
{{ t('+ Associar em lote') }} </button>
      </div>

      <div v-if="!person.linked_transactions || person.linked_transactions.length === 0" class="p-5 text-sm text-muted text-center">
{{ t('Ainda não existem movimentos associados diretamente a') }} {{ person.name }}.
      </div>

      <div v-else>
        <div class="px-5 py-3">
          <label class="flex max-w-sm flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Pesquisar movimentos associados') }}
            <input v-model="txQuery" type="search" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" :placeholder="t('Pesquisar movimentos associados')" />
          </label>
          <p class="mt-1 text-xs text-muted" role="status">{{ t('A mostrar {0} de {1} movimentos associados (desde sempre).', [visibleTransactions.length, sortedTransactions.length]) }}</p>
        </div>
        <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="bg-surface-2 border-b border-line text-xs uppercase text-muted">
            <tr>
              <SortableTh class="px-4 py-2.5" column="date" :label="t('Data')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="description" :label="t('Descrição')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="account_name" :label="t('Conta')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="category_name" :label="t('Categoria')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="type" :label="t('Tipo')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <SortableTh class="px-4 py-2.5" column="amount" align="right" :label="t('Valor')" :active-key="sortKey" :direction="sortDir" @sort="toggleSort" />
              <th class="px-4 py-2.5 text-right">{{ t('Ações') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="tx in visibleTransactions" :key="tx.id" class="hover:bg-surface-2">
              <td class="px-4 py-2.5 whitespace-nowrap text-xs text-ink-2">{{ formatDatePt(tx.date) }}</td>
              <td class="px-4 py-2.5 text-xs font-medium text-ink max-w-xs truncate" :title="tx.description">
                {{ tx.description }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap text-xs text-ink-2">{{ tx.account_name }}</td>
              <td class="px-4 py-2.5 whitespace-nowrap text-xs text-ink-2">
                {{ tx.category_name || t('Sem categoria') }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap">
                <span class="px-2 py-0.5 rounded-full text-xs font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
                  {{ getTransactionTypeMeta(tx.type).label }}
                </span>
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap text-right text-xs font-bold" :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">
                {{ formatCents(tx.amount) }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap text-right">
                <div class="inline-flex items-center gap-1">
                  <button :aria-label="t('Editar movimento {0}', [tx.description])"
                    type="button"
                    :title="t('Editar movimento')"
                    class="p-1 rounded text-muted hover:bg-surface-2 hover:text-ink"
                    @click="emit('edit-transaction', tx)"
                  >
                    <Pencil class="w-3.5 h-3.5" />
                  </button>
                  <button :aria-label="t('Desassociar {0} deste perfil', [tx.description])"
                    type="button"
                    :title="t('Desassociar deste perfil')"
                    class="p-1 rounded text-muted hover:bg-negative-soft hover:text-negative"
                    @click="emit('unlink-transaction', tx)"
                  >
                    <Unlink class="w-3.5 h-3.5" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        </div>
        <div v-if="sortedTransactions.length > visibleTransactions.length" class="px-5 py-3">
          <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="txLimit += 25">{{ t('Mostrar mais movimentos') }}</button>
        </div>
      </div>
    </div>

    <!-- Sugestões Automáticas de Acertos (Pessoas) -->
    <SuggestedMatchesCard
      v-if="!isEntity"
      :suggestions="person.suggested_transactions"
      :busy="suggestionsBusy"
      @accept="emit('accept-suggestion', $event)"
      @accept-bulk="emit('accept-bulk-suggestions', $event)"
    />

    <!-- Botão colapsável opcional para Dívidas em Entidades -->
    <div v-if="isEntity && !hasDebtHistory" class="flex justify-end">
      <button
        type="button"
        class="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"
        :aria-expanded="showEntityDebts" @click="showEntityDebts = !showEntityDebts"
      >
        <component :is="showEntityDebts ? ChevronUp : ChevronDown" class="w-3.5 h-3.5" />
        {{ showEntityDebts ? t('Ocultar Dívidas & Acertos') : t('Mostrar Dívidas & Acertos (opcional)') }}
      </button>
    </div>

    <!-- Secção de Dívidas & Acertos -->
    <template v-if="shouldDisplayDebtsBlock">
      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
        <div class="px-5 py-3.5 border-b border-line flex items-center justify-between">
          <h3 class="text-sm font-semibold text-ink">{{ t('Dívidas & Divisões (') }}{{ person.debts.length }})</h3>
          <div v-if="isEntity" class="flex gap-2">
            <button type="button" class="text-xs font-medium text-accent hover:underline" @click="emit('new-debt')">
{{ t('+ Dívida') }} </button>
            <button type="button" class="text-xs font-medium text-positive hover:underline" @click="emit('new-settlement')">
{{ t('+ Acerto') }} </button>
          </div>
        </div>

        <div v-if="person.debts.length === 0" class="p-5 text-sm text-muted text-center">
{{ t('Sem dívidas registadas com') }} {{ person.name }}.
        </div>

        <div v-else class="divide-y divide-line">
          <div v-for="debt in visibleDebts" :key="debt.id" class="px-5 py-3 flex items-center justify-between gap-4 text-sm">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <p class="font-medium text-ink truncate">{{ debt.description }}</p>
                <span class="px-2 py-0.5 rounded-full text-xs font-medium border" :class="statusBadge[debt.status]">
                  {{ t(statusLabel[debt.status]) }}
                </span>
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
              <button
                v-if="debt.status !== 'SETTLED'"
                type="button"
                class="rounded-md bg-positive-soft border border-positive-line px-2.5 py-1 text-xs font-medium text-positive hover:bg-positive-soft"
                @click="emit('settle-debt', debt)"
              >
{{ t('Acertar') }} </button>
              <button :aria-label="t('Eliminar dívida {0}', [debt.description])"
                type="button"
                class="p-1 text-muted hover:text-negative"
                :title="t('Eliminar dívida')"
                @click="emit('delete-debt', debt)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>
          <div v-if="person.debts.length > visibleDebts.length" class="px-5 py-3">
            <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="debtLimit += 20">{{ t('Mostrar mais dívidas') }}</button>
          </div>
        </div>
      </div>

      <div class="bg-surface rounded-xl border border-line shadow-sm overflow-hidden">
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
                <span v-if="st.debt_description"> {{ t('· Dívida:') }} {{ st.debt_description }}</span>
                <span v-else> {{ t('· Saldo global') }}</span>
                <span v-if="st.transaction_description"> · {{ st.account_name }}: {{ st.transaction_description }}</span>
              </p>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <span class="font-semibold" :class="st.direction === 'PAID_ME' ? 'text-positive' : 'text-accent'">
                {{ formatCents(st.amount) }}
              </span>
              <button :aria-label="t('Desfazer acerto de {0} em {1}', [formatCents(st.amount), formatDatePt(st.date)])"
                type="button"
                class="p-1 text-muted hover:text-negative"
                :title="t('Desfazer acerto')"
                @click="emit('delete-settlement', st)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>
          <div v-if="person.settlements.length > visibleSettlements.length" class="px-5 py-3">
            <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="settlementLimit += 20">{{ t('Mostrar mais acertos') }}</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>