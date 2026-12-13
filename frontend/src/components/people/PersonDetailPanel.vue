<script setup>
// Imports
import { computed } from 'vue';
import { Pencil, Trash2, PlusCircle, CheckCircle2 } from 'lucide-vue-next';
import { formatCents, formatDatePt } from '../../utils/formatters.js';
import SuggestedMatchesCard from './SuggestedMatchesCard.vue';

// Props & Emits
const props = defineProps({
  person: { type: Object, required: true }
});
const emit = defineEmits([
  'edit-person',
  'delete-person',
  'new-debt',
  'new-settlement',
  'settle-debt',
  'accept-suggestion',
  'delete-debt',
  'delete-settlement'
]);

// Variables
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
            :class="person.type === 'ENTITY'
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-sky-50 text-sky-700 border-sky-200'"
          >
            {{ person.type === 'ENTITY' ? 'Entidade' : 'Pessoa' }}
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
          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          @click="emit('new-debt')"
        >
          <PlusCircle class="w-4 h-4 text-indigo-600" />
          Dívida Avulsa
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700"
          @click="emit('new-settlement')"
        >
          <CheckCircle2 class="w-4 h-4" />
          Registar Acerto
        </button>
      </div>
    </div>

    <!-- Resumo Numérico -->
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

    <!-- Sugestões Automáticas -->
    <SuggestedMatchesCard
      :suggestions="person.suggested_transactions"
      @accept="emit('accept-suggestion', $event)"
    />

    <!-- Lista de Dívidas -->
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="px-5 py-3.5 border-b border-slate-200">
        <h3 class="text-sm font-semibold text-slate-900">Dívidas & Divisões ({{ person.debts.length }})</h3>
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

    <!-- Lista de Acertos -->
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
  </div>
</template>