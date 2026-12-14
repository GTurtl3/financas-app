<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { AlertTriangle, Tag, Sparkles } from 'lucide-vue-next';
import { statsService } from '../services/statsService.js';
import { automationService } from '../services/automationService.js';
import { formatCents, getCurrentYearMonth } from '../utils/formatters.js';
import SummaryStatCard from '../components/dashboard/SummaryStatCard.vue';
import AccountBalanceCard from '../components/dashboard/AccountBalanceCard.vue';
import RecentTransactionsList from '../components/dashboard/RecentTransactionsList.vue';

// Variables
const selectedMonth = ref(getCurrentYearMonth());
const loading = ref(false);
const autoOrganizing = ref(false);
const errorMessage = ref('');
const feedbackMessage = ref('');
const dashboard = ref(null);

// Main Logic
async function loadDashboard() {
  loading.value = true;
  errorMessage.value = '';
  try {
    dashboard.value = await statsService.getDashboard(selectedMonth.value);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

async function handleAutoOrganize() {
  autoOrganizing.value = true;
  errorMessage.value = '';
  feedbackMessage.value = '';
  try {
    const res = await automationService.autoOrganize();
    await loadDashboard();
    const totalCat = res.rulesApplied + res.autoCategorized;
    feedbackMessage.value =
      `Auto-organização concluída: ${totalCat} movimento(s) categorizados, ${res.profilesCreated} perfil(is) criados, 
      ${res.transactionsLinkedToProfiles} movimento(s) associados a perfis e ${res.transfersLinked} transferência(s) ligadas.`;
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    autoOrganizing.value = false;
  }
}

// Lifecycle
onMounted(loadDashboard);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-slate-900">Dashboard</h1>
        <p class="text-sm text-slate-500">Resumo atual das tuas finanças (Custo Real)</p>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          :disabled="autoOrganizing"
          class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          @click="handleAutoOrganize"
        >
          <Sparkles class="w-4 h-4 text-emerald-400" />
          {{ autoOrganizing ? 'A organizar...' : 'Auto-Organizar Tudo' }}
        </button>

        <div class="flex items-center gap-2">
          <label for="month-picker" class="text-xs font-medium text-slate-600">Mês:</label>
          <input
            id="month-picker"
            v-model="selectedMonth"
            type="month"
            class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm shadow-sm focus:border-emerald-500 focus:outline-none"
            @change="loadDashboard"
          />
        </div>
      </div>
    </div>

    <div v-if="feedbackMessage" class="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800">
      {{ feedbackMessage }}
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-4 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <div v-if="loading" class="text-sm text-slate-500">A carregar resumo...</div>

    <template v-else-if="dashboard">
      <!-- Alertas Rápidos -->
      <div class="space-y-2">
        <RouterLink
          v-if="dashboard.quarantine_pending > 0"
          to="/importar"
          class="flex items-center justify-between rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100 transition-colors"
        >
          <span class="flex items-center gap-2 font-medium">
            <AlertTriangle class="w-4 h-4 text-amber-600" />
            Tens {{ dashboard.quarantine_pending }} movimento(s) em Quarentena à espera de confirmação.
          </span>
          <span class="text-xs font-semibold underline">Rever agora →</span>
        </RouterLink>

        <RouterLink
          v-if="dashboard.uncategorized_count > 0"
          to="/movimentos?uncategorized=true"
          class="flex items-center justify-between rounded-xl bg-sky-50 border border-sky-200 px-4 py-3 text-sm text-sky-900 hover:bg-sky-100 transition-colors"
        >
          <span class="flex items-center gap-2 font-medium">
            <Tag class="w-4 h-4 text-sky-600" />
            Existem {{ dashboard.uncategorized_count }} movimento(s) sem categoria atribuída.
          </span>
          <span class="text-xs font-semibold underline">Categorizar →</span>
        </RouterLink>
      </div>

      <!-- KPIs Principais -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Património Total"
          :value="formatCents(dashboard.total_net_worth)"
          :tone="dashboard.total_net_worth >= 0 ? 'neutral' : 'negative'"
          subtitle="Soma de todas as contas ativas"
        />
        <SummaryStatCard
          title="Receitas do Mês"
          :value="formatCents(dashboard.current_month.income)"
          tone="positive"
          :subtitle="`Mês ${dashboard.current_month.month}`"
        />
        <SummaryStatCard
          title="Despesas Reais"
          :value="formatCents(dashboard.current_month.expense)"
          tone="negative"
          subtitle="Já descontando divisões e reembolsos"
        />
        <SummaryStatCard
          title="Saldo com Pessoas"
          :value="formatCents(dashboard.people_summary.net_balance)"
          :tone="dashboard.people_summary.net_balance >= 0 ? 'accent' : 'negative'"
          :subtitle="`Devem-te ${formatCents(dashboard.people_summary.total_owed_to_me)} · Deves ${formatCents(dashboard.people_summary.total_i_owe)}`"
        />
      </div>

      <!-- Contas -->
      <div>
        <h2 class="text-base font-semibold text-slate-900 mb-3">Saldos por Conta</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <AccountBalanceCard
            v-for="account in dashboard.accounts"
            :key="account.id"
            :account="account"
          />
        </div>
      </div>

      <!-- Últimos Movimentos -->
      <RecentTransactionsList :transactions="dashboard.recent_transactions" />
    </template>
  </div>
</template>