<script setup>
// Imports
import { computed, ref } from 'vue';
import { Pencil, Trash2, PlusCircle, CheckCircle2, Link2, Unlink, ChevronDown, ChevronUp } from 'lucide-vue-next';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';
import SuggestedMatchesCard from './SuggestedMatchesCard.vue';

// Props & Emits
const props = defineProps({
  person: { type: Object, required: true }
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

const statusBadge = {
  OPEN: 'bg-rose-50 text-rose-700 border-rose-200',
  PARTIAL: 'bg-amber-50 text-amber-800 border-amber-200',
  SETTLED: 'bg-emerald-50 text-emerald-700 border-emerald-200'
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

const balanceLabel = computed(() => {
  if (props.person.net_balance > 0) return 'Deve-te no total';
  if (props.person.net_balance < 0) return 'Tu deves no total';
  return 'Contas liquidadas';
});
</script>

<template>
  <div class="space-y-5">
    <!-- Cabeçalho -->
    <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-xl font-bold text-slate-900">{{ person.name }}</h2>
          <span
            class="px-2 py-0.5 rounded-full text-[11px] font-semibold border"
            :class="isEntity
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-sky-50 text-sky-700 border-sky-200'"
          >
            {{ isEntity ? 'Entidade' : 'Pessoa' }}
          </span>
          <button type="button" class="p-1 text-slate-400 hover:text-slate-700" title="Editar" @click="emit('edit-person', person)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" class="p-1 text-slate-400 hover:text-rose-600" title="Eliminar" @click="emit('delete-person', person)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
        <p v-if="person.match_keywords" class="text-xs text-slate-500 mt-1">
          Palavras-chave: <span class="font-medium text-slate-700">{{ person.match_keywords }}</span>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
          @click="emit('open-link-transactions')"
        >
          <Link2 class="w-4 h-4 text-emerald-400" />
          Associar Movimentos
        </button>

        <button
          v-if="!isEntity"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          @click="emit('new-debt')"
        >
          <PlusCircle class="w-4 h-4 text-indigo-600" />
          Dívida Avulsa
        </button>

        <button
          v-if="!isEntity"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700"
          @click="emit('new-settlement')"
        >
          <CheckCircle2 class="w-4 h-4" />
          Registar Acerto
        </button>
      </div>
    </div>

    <!-- Cartões de Resumo: ENTIDADE -->
    <div v-if="isEntity && person.activity_summary" class="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <div class="bg-white rounded-xl border border-slate-200 p-3.5">
        <p class="text-[11px] uppercase text-slate-500">Total Gasto</p>
        <p class="text-lg font-bold text-rose-600 mt-1">{{ formatCents(person.activity_summary.total_spent) }}</p>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 p-3.5">
        <p class="text-[11px] uppercase text-slate-500">Total Recebido</p>
        <p class="text-lg font-bold text-emerald-600 mt-1">{{ formatCents(person.activity_summary.total_received) }}</p>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 p-3.5">
        <p class="text-[11px] uppercase text-slate-500">Balanço Líquido</p>
        <p
          class="text-lg font-bold mt-1"
          :class="person.activity_summary.net_flow >= 0 ? 'text-emerald-600' : 'text-slate-900'"
        >
          {{ formatCents(person.activity_summary.net_flow) }}
        </p>
      </div>
      <div class="bg-white rounded-xl border border-slate-200 p-3.5">
        <p class="text-[11px] uppercase text-slate-500">N.º de Movimentos</p>
        <p class="text-lg font-bold text-slate-900 mt-1">{{ person.activity_summary.transaction_count }}</p>
      </div>
    </div>

    <!-- Cartões de Resumo: PESSOA -->
    <template v-else>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div class="bg-white rounded-xl border border-slate-200 p-3.5">
          <p class="text-[11px] uppercase text-slate-500">{{ balanceLabel }}</p>
          <p
            class="text-lg font-bold mt-1"
            :class="person.net_balance > 0 ? 'text-emerald-600' : person.net_balance < 0 ? 'text-rose-600' : 'text-slate-700'"
          >
            {{ formatCents(Math.abs(person.net_balance)) }}
          </p>
        </div>
        <div class="bg-white rounded-xl border border-slate-200 p-3.5">
          <p class="text-[11px] uppercase text-slate-500">Devem-me</p>
          <p class="text-base font-semibold text-slate-900 mt-1">{{ formatCents(person.owed_to_me_total) }}</p>
        </div>
        <div class="bg-white rounded-xl border border-slate-200 p-3.5">
          <p class="text-[11px] uppercase text-slate-500">Já me pagaram</p>
          <p class="text-base font-semibold text-emerald-600 mt-1">{{ formatCents(person.paid_me_total) }}</p>
        </div>
        <div class="bg-white rounded-xl border border-slate-200 p-3.5">
          <p class="text-[11px] uppercase text-slate-500">Eu devo</p>
          <p class="text-base font-semibold text-slate-900 mt-1">{{ formatCents(person.i_owe_total) }}</p>
        </div>
        <div class="bg-white rounded-xl border border-slate-200 p-3.5">
          <p class="text-[11px] uppercase text-slate-500">Já paguei</p>
          <p class="text-base font-semibold text-indigo-600 mt-1">{{ formatCents(person.i_paid_total) }}</p>
        </div>
      </div>

      <div
        v-if="person.activity_summary && person.activity_summary.transaction_count > 0"
        class="bg-slate-50 rounded-xl border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"
      >
        <span>
          <strong>Atividade direta ({{ person.activity_summary.transaction_count }} mov.):</strong>
          Gasto {{ formatCents(person.activity_summary.total_spent) }} · Recebido {{ formatCents(person.activity_summary.total_received) }}
        </span>
        <span class="font-semibold text-slate-900">
          Fluxo líquido: {{ formatCents(person.activity_summary.net_flow) }}
        </span>
      </div>
    </template>

    <!-- Movimentos Associados Diretamente -->
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
        <h3 class="text-sm font-semibold text-slate-900">
          Movimentos Associados ({{ person.linked_transactions?.length || 0 }})
        </h3>
        <button
          type="button"
          class="text-xs font-medium text-emerald-600 hover:underline"
          @click="emit('open-link-transactions')"
        >
          + Associar em lote
        </button>
      </div>

      <div v-if="!person.linked_transactions || person.linked_transactions.length === 0" class="p-5 text-sm text-slate-500 text-center">
        Ainda não existem movimentos associados diretamente a {{ person.name }}.
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th class="px-4 py-2.5">Data</th>
              <th class="px-4 py-2.5">Descrição</th>
              <th class="px-4 py-2.5">Conta</th>
              <th class="px-4 py-2.5">Categoria</th>
              <th class="px-4 py-2.5">Tipo</th>
              <th class="px-4 py-2.5 text-right">Valor</th>
              <th class="px-4 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="tx in person.linked_transactions" :key="tx.id" class="hover:bg-slate-50">
              <td class="px-4 py-2.5 whitespace-nowrap text-xs text-slate-600">{{ formatDatePt(tx.date) }}</td>
              <td class="px-4 py-2.5 text-xs font-medium text-slate-900 max-w-xs truncate" :title="tx.description">
                {{ tx.description }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap text-xs text-slate-600">{{ tx.account_name }}</td>
              <td class="px-4 py-2.5 whitespace-nowrap text-xs text-slate-600">
                {{ tx.category_name || 'Sem categoria' }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap">
                <span class="px-2 py-0.5 rounded-full text-[11px] font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
                  {{ getTransactionTypeMeta(tx.type).label }}
                </span>
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap text-right text-xs font-bold" :class="tx.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'">
                {{ formatCents(tx.amount) }}
              </td>
              <td class="px-4 py-2.5 whitespace-nowrap text-right">
                <div class="inline-flex items-center gap-1">
                  <button
                    type="button"
                    title="Editar movimento"
                    class="p-1 rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    @click="emit('edit-transaction', tx)"
                  >
                    <Pencil class="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Desassociar deste perfil"
                    class="p-1 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
    </div>

    <!-- Sugestões Automáticas de Acertos (Pessoas) -->
    <SuggestedMatchesCard
      v-if="!isEntity"
      :suggestions="person.suggested_transactions"
      @accept="emit('accept-suggestion', $event)"
      @accept-bulk="emit('accept-bulk-suggestions', $event)"
    />

    <!-- Botão colapsável opcional para Dívidas em Entidades -->
    <div v-if="isEntity && !hasDebtHistory" class="flex justify-end">
      <button
        type="button"
        class="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
        @click="showEntityDebts = !showEntityDebts"
      >
        <component :is="showEntityDebts ? ChevronUp : ChevronDown" class="w-3.5 h-3.5" />
        {{ showEntityDebts ? 'Ocultar Dívidas & Acertos' : 'Mostrar Dívidas & Acertos (opcional)' }}
      </button>
    </div>

    <!-- Secção de Dívidas & Acertos -->
    <template v-if="shouldDisplayDebtsBlock">
      <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 class="text-sm font-semibold text-slate-900">Dívidas & Divisões ({{ person.debts.length }})</h3>
          <div v-if="isEntity" class="flex gap-2">
            <button type="button" class="text-xs font-medium text-indigo-600 hover:underline" @click="emit('new-debt')">
              + Dívida
            </button>
            <button type="button" class="text-xs font-medium text-emerald-600 hover:underline" @click="emit('new-settlement')">
              + Acerto
            </button>
          </div>
        </div>

        <div v-if="person.debts.length === 0" class="p-5 text-sm text-slate-500 text-center">
          Sem dívidas registadas com {{ person.name }}.
        </div>

        <div v-else class="divide-y divide-slate-100">
          <div v-for="debt in person.debts" :key="debt.id" class="px-5 py-3 flex items-center justify-between gap-4 text-sm">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <p class="font-medium text-slate-900 truncate">{{ debt.description }}</p>
                <span class="px-2 py-0.5 rounded-full text-[11px] font-medium border" :class="statusBadge[debt.status]">
                  {{ statusLabel[debt.status] }}
                </span>
              </div>
              <p class="text-xs text-slate-500 mt-0.5">
                {{ formatDatePt(debt.date) }} ·
                {{ debt.direction === 'OWED_TO_ME' ? 'Deve-me' : 'Eu devo' }} ·
                {{ debt.transaction_id ? 'Divisão bancária' : 'Avulsa' }}
                <span v-if="debt.settled_amount > 0"> · Acertado: {{ formatCents(debt.settled_amount) }}</span>
              </p>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <span class="font-semibold text-slate-900">{{ formatCents(debt.amount) }}</span>
              <button
                v-if="debt.status !== 'SETTLED'"
                type="button"
                class="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                @click="emit('settle-debt', debt)"
              >
                Acertar
              </button>
              <button
                type="button"
                class="p-1 text-slate-400 hover:text-rose-600"
                title="Eliminar dívida"
                @click="emit('delete-debt', debt)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-5 py-3.5 border-b border-slate-200">
          <h3 class="text-sm font-semibold text-slate-900">Histórico de Acertos ({{ person.settlements.length }})</h3>
        </div>

        <div v-if="person.settlements.length === 0" class="p-5 text-sm text-slate-500 text-center">
          Ainda não existem acertos registados.
        </div>

        <div v-else class="divide-y divide-slate-100">
          <div v-for="st in person.settlements" :key="st.id" class="px-5 py-3 flex items-center justify-between gap-4 text-sm">
            <div class="min-w-0">
              <p class="font-medium text-slate-900">
                {{ st.direction === 'PAID_ME' ? `${person.name} pagou-me` : `Paguei a ${person.name}` }}
                <span class="text-xs font-normal text-slate-500">
                  ({{ st.payment_method === 'BANK_TRANSFER' ? 'Transferência' : 'Dinheiro' }})
                </span>
              </p>
              <p class="text-xs text-slate-500 mt-0.5">
                {{ formatDatePt(st.date) }}
                <span v-if="st.debt_description"> · Dívida: {{ st.debt_description }}</span>
                <span v-else> · Saldo global</span>
                <span v-if="st.transaction_description"> · {{ st.account_name }}: {{ st.transaction_description }}</span>
              </p>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <span class="font-semibold" :class="st.direction === 'PAID_ME' ? 'text-emerald-600' : 'text-indigo-600'">
                {{ formatCents(st.amount) }}
              </span>
              <button
                type="button"
                class="p-1 text-slate-400 hover:text-rose-600"
                title="Desfazer acerto"
                @click="emit('delete-settlement', st)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>