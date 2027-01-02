<script setup>
// --- Imports ---
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { AlertTriangle, CheckCircle2, UploadCloud } from 'lucide-vue-next';
import { statsService } from '../services/statsService.js';
import { formatCents, getCurrentYearMonth, maskSensitiveText } from '../utils/formatters.js';
import { intlLocale } from '../i18n/index.js';
import PageHeader from '../components/layout/PageHeader.vue';
import OnboardingSteps from '../components/dashboard/OnboardingSteps.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiCard from '../components/ui/UiCard.vue';
import UiEmptyState from '../components/ui/UiEmptyState.vue';
import UiErrorState from '../components/ui/UiErrorState.vue';
import UiLoadingState from '../components/ui/UiLoadingState.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { createRequestSequencer } from '../utils/requestSequence.js';

// --- Variables ---
const selectedMonth = ref(''); // vazio = backend escolhe o último mês com dados
const loading = ref(true);
const errorMessage = ref('');
const dashboard = ref(null);

const shownMonth = computed(() => selectedMonth.value || dashboard.value?.current_month?.month || getCurrentYearMonth());
const selectedMonthLabel = computed(() => {
  const [y, m] = shownMonth.value.split('-').map(Number);
  if (!y || !m) return shownMonth.value;
  return new Intl.DateTimeFormat(intlLocale.value, { month: 'long', year: 'numeric' })
    .format(new Date(y, m - 1, 1));
});
const monthOptions = computed(() => {
  const [cy, cm] = getCurrentYearMonth().split('-').map(Number);
  const options = Array.from({ length: 120 }, (_, i) => {
    const d = new Date(cy, cm - 1 - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { value, label: new Intl.DateTimeFormat(intlLocale.value, { month: 'long', year: 'numeric' }).format(d) };
  });
  if (!options.some((o) => o.value === shownMonth.value)) {
    const [y, m] = shownMonth.value.split('-').map(Number);
    options.push({ value: shownMonth.value, label: new Intl.DateTimeFormat(intlLocale.value, { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)) });
  }
  return options;
});
const monthIsEmpty = computed(() => dashboard.value
  && dashboard.value.current_month.income === 0
  && dashboard.value.current_month.expense === 0);
const needsAttention = computed(() => dashboard.value
  ? dashboard.value.quarantine_pending + dashboard.value.uncategorized_count
  : 0);
const nextStep = computed(() => {
  if (!dashboard.value) return null;
  if (dashboard.value.quarantine_pending > 0) return { to: '/organizar?tab=IMPORT', count: dashboard.value.quarantine_pending, label: t('{0} movimento(s) em quarentena', [dashboard.value.quarantine_pending]), action: t('Rever agora →') };
  if (dashboard.value.uncategorized_count > 0) return { to: '/movimentos?uncategorized=true', count: dashboard.value.uncategorized_count, label: t('{0} movimento(s) sem categoria', [dashboard.value.uncategorized_count]), action: t('Categorizar →') };
  return null;
});
const isEmpty = computed(() => dashboard.value
  && dashboard.value.recent_transactions.length === 0
  && dashboard.value.total_net_worth === 0);

// Onboarding leve: ignorável e persistente neste navegador.
const ONBOARDING_KEY = 'financas-onboarding-dismissed';
const onboardingDismissed = ref(false);
try { onboardingDismissed.value = localStorage.getItem(ONBOARDING_KEY) === '1'; } catch { /* opcional */ }
function dismissOnboarding() {
  onboardingDismissed.value = true;
  try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch { /* opcional */ }
}

// --- Main Logic ---
const dashboardSeq = createRequestSequencer();
async function loadDashboard() {
  const token = dashboardSeq.next();
  loading.value = true;
  errorMessage.value = '';
  try {
    const data = await statsService.getDashboard(selectedMonth.value || undefined);
    if (!dashboardSeq.isCurrent(token)) return;
    dashboard.value = data;
  } catch (error) {
    if (dashboardSeq.isCurrent(token)) errorMessage.value = error.message;
  } finally {
    if (dashboardSeq.isCurrent(token)) loading.value = false;
  }
}

// --- Lifecycle ---
// Trocar mês recarrega sempre (watch, sem depender do @change do select).
watch(selectedMonth, (month) => { if (month) loadDashboard(); });
onMounted(() => {
  loadDashboard();
  window.addEventListener('transactions-updated', loadDashboard);
});
onUnmounted(() => window.removeEventListener('transactions-updated', loadDashboard));
</script>

<template>
  <div class="w-full space-y-6">
    <PageHeader
      :title="t('Início')"
      :description="t('Quanto tens, como vai o mês e o que precisa de ti.')"
    >
      <template #actions>
        <span class="text-sm font-medium text-ink-2" aria-hidden="true">{{ t('Mês:') }}</span>
        <UiSelect id="month-picker" :model-value="shownMonth" :aria-label="t('Mês:')" :options="monthOptions" input-class="w-auto first-letter:uppercase" @update:model-value="selectedMonth = $event" />
      </template>
    </PageHeader>

    <UiErrorState v-if="errorMessage" :message="errorMessage" autofocus
      :retry-label="t('Tentar outra vez')" @retry="loadDashboard" />
    <UiLoadingState v-if="loading" :label="t('A carregar resumo...')" />

    <template v-else-if="dashboard">
      <OnboardingSteps v-if="isEmpty && !onboardingDismissed" @dismiss="dismissOnboarding" />
      <UiEmptyState
        v-else-if="isEmpty"
        :title="t('Ainda não há movimentos')"
        :description="t('Importa um extrato ou regista o primeiro movimento para veres aqui o resumo.')"
      >
        <template #actions>
          <RouterLink to="/importar" class="btn-primary">
            <UploadCloud class="h-5 w-5" aria-hidden="true" />
            {{ t('Importar extrato') }}
          </RouterLink>
          <RouterLink to="/movimentos" class="btn-secondary">{{ t('Ver movimentos') }}</RouterLink>
        </template>
      </UiEmptyState>

      <template v-else>
        <section aria-labelledby="precisa-de-ti" class="space-y-2">
          <h2 id="precisa-de-ti" class="text-base font-semibold text-ink">{{ t('O que precisa de ti') }}</h2>
          <p v-if="needsAttention === 0" class="flex items-center gap-2 rounded-xl border border-positive-line bg-positive-soft px-4 py-3 text-sm font-medium text-positive-strong">
            <CheckCircle2 class="h-5 w-5 shrink-0" aria-hidden="true" />
            {{ t('Está tudo organizado. Nada à espera de revisão.') }}
          </p>
          <RouterLink v-if="nextStep" :to="nextStep.to"
            class="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-sm text-warning-ink">
            <span class="flex items-center gap-2 font-medium">
              <AlertTriangle class="h-5 w-5 shrink-0" aria-hidden="true" />{{ nextStep.label }}
            </span>
            <span class="font-semibold underline">{{ nextStep.action }}</span>
          </RouterLink>
          <p v-if="needsAttention > (nextStep?.count || 0)" class="text-sm text-muted">
            {{ t('Depois: {0} outro(s) movimento(s) para rever.', [needsAttention - nextStep.count]) }}
          </p>
        </section>

        <div class="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <UiCard as="section" aria-labelledby="quanto-tenho">
          <h2 id="quanto-tenho" class="text-sm font-medium text-muted">{{ t('Saldo das contas') }}</h2>
          <p class="mt-1 text-4xl font-bold tabular-nums tracking-tight text-ink">
            {{ formatCents(dashboard.total_net_worth) }}
          </p>
          <p class="mt-1 text-sm text-muted">{{ t('Soma de todas as contas ativas') }}</p>

          <ul class="mt-4 divide-y divide-line border-t border-line">
              <li v-for="account in dashboard.accounts" :key="account.id" class="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span class="font-medium text-ink">{{ maskSensitiveText(account.name) }}
                  <span v-if="account.statement_balance !== null && account.statement_balance !== undefined" class="block text-xs font-normal text-muted">
                    {{ t('Saldo do extrato') }}<span v-if="account.statement_balance_date"> · {{ account.statement_balance_date }}</span>
                    <span v-if="account.balance_difference"> · {{ t('diferença movimentos vs extrato: {0}', [formatCents(account.balance_difference)]) }}</span>
                    <span v-else> · {{ t('reconciliado') }}</span>
                  </span>
                  <span v-else class="block text-xs font-normal text-warning-ink">{{ t('Sem saldo de extrato — soma de movimentos, pode não ser o saldo real') }}</span>
                </span>
                <span class="tabular-nums font-semibold" :class="account.current_balance >= 0 ? 'text-ink' : 'text-negative'">
                  {{ formatCents(account.current_balance) }}
                </span>
              </li>
          </ul>
        </UiCard>

        <UiCard as="section" aria-labelledby="como-vai-mes">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="como-vai-mes" class="text-base font-semibold text-ink">{{ t('Como vai o mês') }} <span class="font-normal text-muted">· {{ selectedMonthLabel }}</span></h2>
            <RouterLink to="/estatisticas" class="text-sm font-medium text-accent underline">{{ t('Ver análise') }}</RouterLink>
          </div>
          <dl class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <dt class="text-sm text-muted">{{ t('Entradas') }}</dt>
              <dd class="mt-1 text-xl font-bold tabular-nums text-positive">{{ formatCents(dashboard.current_month.income) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">{{ t('Despesas reais') }}</dt>
              <dd class="mt-1 text-xl font-bold tabular-nums text-negative">{{ formatCents(dashboard.current_month.expense) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">{{ t('Balanço') }}</dt>
              <dd class="mt-1 text-xl font-bold tabular-nums" :class="dashboard.current_month.net >= 0 ? 'text-positive' : 'text-negative'">
                {{ formatCents(dashboard.current_month.net) }}
              </dd>
            </div>
          </dl>
          <div v-if="monthIsEmpty" class="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <p class="text-sm text-muted">{{ t('Sem movimentos em {0}.', [selectedMonthLabel]) }}</p>
            <UiButton variant="primary" v-if="dashboard.latest_transaction_month && dashboard.latest_transaction_month !== shownMonth" @click="selectedMonth = dashboard.latest_transaction_month">{{ t('Ver último mês com dados') }}</UiButton>
            <RouterLink v-else to="/importar" class="btn-primary">{{ t('Importar extrato') }}</RouterLink>
          </div>
          <details v-if="dashboard.people_summary.net_balance !== 0" class="mt-4 border-t border-line pt-3">
            <summary class="cursor-pointer py-2 text-sm font-semibold text-ink">{{ t('Saldo com pessoas') }}</summary>
            <p class="text-sm text-muted">
              {{ t('Saldo atual com pessoas (todas)') }}:
              <strong class="tabular-nums text-ink">{{ formatCents(dashboard.people_summary.net_balance) }}</strong>
              · {{ t('Devem-te {0} · Deves {1}', [formatCents(dashboard.people_summary.total_owed_to_me), formatCents(dashboard.people_summary.total_i_owe)]) }}
            </p>
          </details>
        </UiCard>
        </div>

        <UiCard v-if="dashboard.recent_transactions.length" as="section" aria-labelledby="recentes">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="recentes" class="text-base font-semibold text-ink">{{ t('Movimentos recentes') }}</h2>
            <RouterLink to="/movimentos" class="text-sm font-medium text-accent underline">{{ t('Ver todos →') }}</RouterLink>
          </div>
          <ul class="mt-3 divide-y divide-line">
            <li v-for="tx in dashboard.recent_transactions" :key="tx.id" class="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span class="min-w-0">
                <span class="block truncate font-medium text-ink" :title="maskSensitiveText(tx.description)">{{ maskSensitiveText(tx.description) }}</span>
                <span class="block text-xs text-muted">{{ tx.date }} · {{ maskSensitiveText(tx.account_name) }}<span v-if="tx.category_name"> · {{ maskSensitiveText(tx.category_name) }}</span></span>
              </span>
              <span class="shrink-0 tabular-nums font-semibold" :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">{{ formatCents(tx.amount) }}</span>
            </li>
          </ul>
        </UiCard>
      </template>
    </template>
  </div>
</template>
