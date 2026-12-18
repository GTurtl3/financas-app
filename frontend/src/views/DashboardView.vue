<script setup>
// Imports
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { onMounted, onUnmounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { AlertTriangle, Tag } from 'lucide-vue-next';
import { statsService } from '../services/statsService.js';
import { formatCents, getCurrentYearMonth } from '../utils/formatters.js';
import SummaryStatCard from '../components/dashboard/SummaryStatCard.vue';
import AccountBalanceCard from '../components/dashboard/AccountBalanceCard.vue';
import TopRankingsPanel from '../components/dashboard/TopRankingsPanel.vue';
import RecentTransactionsList from '../components/dashboard/RecentTransactionsList.vue';

// Variables
const selectedMonth = ref(getCurrentYearMonth());
const loading = ref(false);
const errorMessage = ref('');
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

// Lifecycle
onMounted(() => {
  loadDashboard();
  window.addEventListener('transactions-updated', loadDashboard);
});

onUnmounted(() => {
  window.removeEventListener('transactions-updated', loadDashboard);
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold text-ink">{{ t('Início') }}</h1>
        <p class="text-sm text-muted">{{ t('Resumo atual das tuas finanças (Custo Real)') }}</p>
      </div>

      <div class="flex items-center gap-2">
        <label for="month-picker" class="text-xs font-semibold text-ink-2">{{ t('Mês:') }}</label>
        <input
          id="month-picker"
          v-model="selectedMonth"
          type="month"
          class="min-h-[44px] rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm shadow-sm focus:border-primary focus:outline-none"
          @change="loadDashboard"
        />
      </div>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-4 text-sm text-negative" role="alert">
      {{ errorMessage }}
    </div>

    <div v-if="loading" class="text-sm text-muted">{{ t('A carregar resumo...') }}</div>

    <template v-else-if="dashboard">
      <!-- Alertas Rápidos -->
      <div class="space-y-2">
        <RouterLink
          v-if="dashboard.quarantine_pending > 0"
          to="/importar"
          class="flex items-center justify-between rounded-xl bg-warning-soft border border-warning-line px-4 py-3 text-sm text-warning-ink hover:bg-warning-soft transition-colors"
        >
          <span class="flex items-center gap-2 font-medium">
            <AlertTriangle class="w-4 h-4 text-warning-ink" />
{{ t('Tens') }} {{ dashboard.quarantine_pending }} {{ t('movimento(s) em Quarentena à espera de confirmação.') }} </span>
          <span class="text-xs font-semibold underline">{{ t('Rever agora →') }}</span>
        </RouterLink>

        <RouterLink
          v-if="dashboard.uncategorized_count > 0"
          to="/movimentos?uncategorized=true"
          class="flex items-center justify-between rounded-xl bg-info-soft border border-info-line px-4 py-3 text-sm text-info-ink hover:bg-info-soft transition-colors"
        >
          <span class="flex items-center gap-2 font-medium">
            <Tag class="w-4 h-4 text-info-ink" />
{{ t('Existem') }} {{ dashboard.uncategorized_count }} {{ t('movimento(s) sem categoria atribuída.') }} </span>
          <span class="text-xs font-semibold underline">{{ t('Categorizar →') }}</span>
        </RouterLink>
      </div>

      <!-- KPIs Principais -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryStatCard
          :title="t('Património Total')"
          :value="formatCents(dashboard.total_net_worth)"
          :tone="dashboard.total_net_worth >= 0 ? 'neutral' : 'negative'"
          :subtitle="t('Soma de todas as contas ativas')"
        />
        <SummaryStatCard
          :title="t('Receitas do Mês')"
          :value="formatCents(dashboard.current_month.income)"
          tone="positive"
          :subtitle="t('Mês {0}', [dashboard.current_month.month])"
        />
        <SummaryStatCard
          :title="t('Despesas Reais')"
          :value="formatCents(dashboard.current_month.expense)"
          tone="negative"
          :subtitle="t('Já descontando divisões e reembolsos')"
        />
        <SummaryStatCard
          :title="t('Saldo com Pessoas')"
          :value="formatCents(dashboard.people_summary.net_balance)"
          :tone="dashboard.people_summary.net_balance >= 0 ? 'accent' : 'negative'"
          :subtitle="t('Devem-te {0} · Deves {1}', [formatCents(dashboard.people_summary.total_owed_to_me), formatCents(dashboard.people_summary.total_i_owe)])"
        />
      </div>

      <!-- Contas -->
      <div>
        <h2 class="text-base font-semibold text-ink mb-3">{{ t('Saldos por Conta') }}</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <AccountBalanceCard
            v-for="account in dashboard.accounts"
            :key="account.id"
            :account="account"
          />
        </div>
      </div>

      <!-- Top 5 Categorias e Top 5 Perfis do Mês -->
      <TopRankingsPanel
        :top-categories="dashboard.top_categories || []"
        :top-profiles="dashboard.top_profiles || []"
      />

      <!-- Últimos Movimentos -->
      <RecentTransactionsList :transactions="dashboard.recent_transactions" />
    </template>
  </div>
</template>