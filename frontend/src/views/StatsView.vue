<script setup>
// Imports
import { onMounted, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { statsService } from '../services/statsService.js';
import { accountService } from '../services/accountService.js';
import { formatCents } from '../utils/formatters.js';
import SummaryStatCard from '../components/dashboard/SummaryStatCard.vue';
import CategoryDoughnutChart from '../components/stats/CategoryDoughnutChart.vue';
import MonthlyEvolutionBarChart from '../components/stats/MonthlyEvolutionBarChart.vue';

// Variables
const accounts = ref([]);
const stats = ref(null);
const loading = ref(false);
const errorMessage = ref('');

const filters = reactive({
  mode: 'REAL_COST',
  startDate: '',
  endDate: '',
  accountId: ''
});

// Helper Methods
function setMode(nextMode) {
  if (filters.mode === nextMode) return;
  filters.mode = nextMode;
  loadStats();
}

function applyQuickPreset(preset) {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');

  if (preset === 'THIS_MONTH') {
    const lastDay = String(new Date(year, now.getMonth() + 1, 0).getDate()).padStart(2, '0');
    filters.startDate = `${year}-${month}-01`;
    filters.endDate = `${year}-${month}-${lastDay}`;
  } else if (preset === 'THIS_YEAR') {
    filters.startDate = `${year}-01-01`;
    filters.endDate = `${year}-12-31`;
  } else {
    filters.startDate = '';
    filters.endDate = '';
  }

  loadStats();
}

// Main Logic
async function loadStats() {
  loading.value = true;
  errorMessage.value = '';
  try {
    stats.value = await statsService.getOverview(filters);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

// Lifecycle
onMounted(async () => {
  accounts.value = await accountService.getAll();
  await loadStats();
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-slate-900">Estatísticas</h1>
        <p class="text-sm text-slate-500">
          {{ filters.mode === 'REAL_COST'
            ? 'Modo Custo Real: desconta partes devidas por terceiros, acertos de dívida e reembolsos.'
            : 'Modo Fluxo de Caixa: mostra todas as entradas e saídas reais das contas (exceto transferências internas).' }}
        </p>
      </div>

      <!-- Toggle Custo Real / Fluxo de Caixa -->
      <div class="inline-flex rounded-xl bg-slate-200 p-1 self-start">
        <button
          type="button"
          class="rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors"
          :class="filters.mode === 'REAL_COST' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          @click="setMode('REAL_COST')"
        >
          Custo Real
        </button>
        <button
          type="button"
          class="rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors"
          :class="filters.mode === 'CASH_FLOW' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          @click="setMode('CASH_FLOW')"
        >
          Fluxo de Caixa
        </button>
      </div>
    </div>

    <!-- Barra de Filtros -->
    <div class="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-slate-500">De:</span>
          <input v-model="filters.startDate" type="date" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" @change="loadStats" />
        </div>
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-slate-500">Até:</span>
          <input v-model="filters.endDate" type="date" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" @change="loadStats" />
        </div>
        <select v-model="filters.accountId" class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" @change="loadStats">
          <option value="">Todas as contas</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </select>
      </div>

      <div class="flex items-center gap-1.5">
        <button type="button" class="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50" @click="applyQuickPreset('THIS_MONTH')">
          Este mês
        </button>
        <button type="button" class="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50" @click="applyQuickPreset('THIS_YEAR')">
          Este ano
        </button>
        <button type="button" class="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50" @click="applyQuickPreset('ALL')">
          Tudo
        </button>
      </div>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <div v-if="loading" class="text-sm text-slate-500">A calcular estatísticas...</div>

    <template v-else-if="stats">
      <!-- Totais -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryStatCard title="Receitas" :value="formatCents(stats.totals.income)" tone="positive" />
        <SummaryStatCard title="Despesas" :value="formatCents(stats.totals.expense)" tone="negative" />
        <SummaryStatCard
          title="Balanço Líquido"
          :value="formatCents(stats.totals.net)"
          :tone="stats.totals.net >= 0 ? 'positive' : 'negative'"
        />
        <SummaryStatCard
          title="Taxa de Poupança"
          :value="stats.totals.savings_rate !== null ? `${stats.totals.savings_rate}%` : '—'"
          tone="accent"
        />
      </div>

      <!-- Gráficos -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <h2 class="text-base font-semibold text-slate-900">Despesas por Categoria</h2>
          <CategoryDoughnutChart :categories="stats.by_category" />

          <div v-if="stats.by_category.length > 0" class="divide-y divide-slate-100 pt-2">
            <div v-for="cat in stats.by_category" :key="cat.category_name" class="py-2 flex items-center justify-between text-xs">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full" :style="{ backgroundColor: cat.category_color }"></span>
                <span class="font-medium text-slate-800">{{ cat.category_name }}</span>
                <span class="text-slate-400">({{ cat.transaction_count }})</span>
              </div>
              <div class="flex items-center gap-3">
                <span class="text-slate-500">{{ cat.percentage }}%</span>
                <span class="font-semibold text-slate-900 w-20 text-right">{{ formatCents(cat.total_amount) }}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <h2 class="text-base font-semibold text-slate-900">Evolução Mensal</h2>
          <MonthlyEvolutionBarChart :months="stats.monthly_evolution" />
        </div>
      </div>

      <!-- Resumo por Pessoa -->
      <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 class="text-base font-semibold text-slate-900">Resumo de Dívidas por Pessoa</h2>
          <RouterLink to="/pessoas" class="text-xs font-medium text-emerald-600 hover:underline">Gerir pessoas →</RouterLink>
        </div>

        <div v-if="stats.people_breakdown.length === 0" class="p-5 text-sm text-slate-500 text-center">
          Sem pessoas registadas.
        </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th class="px-4 py-2.5">Pessoa</th>
              <th class="px-4 py-2.5 text-right">Devem-me</th>
              <th class="px-4 py-2.5 text-right">Já Pagou</th>
              <th class="px-4 py-2.5 text-right">Eu Devo</th>
              <th class="px-4 py-2.5 text-right">Já Paguei</th>
              <th class="px-4 py-2.5 text-right">Saldo Líquido</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="p in stats.people_breakdown" :key="p.id">
              <td class="px-4 py-2.5 font-medium text-slate-900">{{ p.name }}</td>
              <td class="px-4 py-2.5 text-right text-slate-600">{{ formatCents(p.owed_to_me_total) }}</td>
              <td class="px-4 py-2.5 text-right text-slate-600">{{ formatCents(p.paid_me_total) }}</td>
              <td class="px-4 py-2.5 text-right text-slate-600">{{ formatCents(p.i_owe_total) }}</td>
              <td class="px-4 py-2.5 text-right text-slate-600">{{ formatCents(p.i_paid_total) }}</td>
              <td
                class="px-4 py-2.5 text-right font-bold"
                :class="p.net_balance > 0 ? 'text-emerald-600' : p.net_balance < 0 ? 'text-rose-600' : 'text-slate-400'"
              >
                {{ formatCents(p.net_balance) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>