<script setup>
// Insights da Análise (subidas, anomalias, custo por pessoa), colapsado.
// Cada item liga ao destino real (recorrente/movimentos/perfil).
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from '../../i18n/index.js';
import { insightsService } from '../../services/insightsService.js';
import { formatCents, formatLocaleNumber, maskSensitiveText } from '../../utils/formatters.js';
import UiCard from '../ui/UiCard.vue';
import UiButton from '../ui/UiButton.vue';
const { t } = useI18n();

const props = defineProps({
  insights: { type: Object, default: null },
  selectedYear: { type: Number, required: true }
});
const hasInsights = computed(() => props.insights
  && (props.insights.price_rises.length || props.insights.anomalies.length || props.insights.person_costs.length));
</script>

<template>
  <details v-if="hasInsights" class="rounded-xl border border-line bg-surface px-4 py-2">
    <summary class="cursor-pointer py-2 font-semibold text-ink">{{ t('Insights') }}</summary>
    <UiCard :padded="false" class="p-4" aria-labelledby="insights-titulo">
      <h2 id="insights-titulo" class="text-lg font-semibold text-ink">{{ t('Insights') }}</h2>
      <p class="mt-1 text-xs text-muted">{{ t('Âmbito: subidas vs mediana dos pagamentos anteriores do recorrente; anomalias = mês atual vs mediana dos 6 meses anteriores; custo por pessoa = total desde sempre (meses mostrados: últimos 12).') }}</p>
      <ul v-if="insights.price_rises.length" class="mt-2 space-y-1 text-sm text-ink">
        <li v-for="rise in insights.price_rises" :key="rise.recurring_id" class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t('Subida de preço:') }} <strong>{{ rise.name }}</strong> {{ t('passou para') }} {{ formatCents(rise.latest_amount) }}
          (+{{ formatLocaleNumber(rise.increase_percent, 1) }}{{ t('% vs mediana anterior') }} {{ formatCents(rise.previous_median) }}).</span>
          <RouterLink :to="{ path: '/planeamento', query: { tab: 'RECURRING' } }" class="shrink-0 text-xs font-medium text-accent underline" :aria-label="t('Rever recorrente {0} no planeamento', [rise.name])">{{ t('Rever recorrente') }}</RouterLink>
        </li>
      </ul>
      <ul v-if="insights.anomalies.length" class="mt-2 space-y-1 text-sm text-ink">
        <li v-for="item in insights.anomalies" :key="item.category" class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ t('Despesa anómala em') }} <strong>{{ maskSensitiveText(item.category) }}</strong>: {{ formatCents(-item.current_month_spent) }} {{ t('este mês,') }} {{ formatLocaleNumber(item.ratio, 1) }}{{ t('× a mediana dos meses anteriores (') }}{{ formatCents(-item.previous_median) }}).</span>
          <RouterLink :to="{ path: '/movimentos', query: { search: item.category } }" class="shrink-0 text-xs font-medium text-accent underline" :aria-label="t('Ver movimentos de {0}', [maskSensitiveText(item.category)])">{{ t('Ver movimentos') }}</RouterLink>
        </li>
      </ul>
      <div v-if="insights.person_costs.length" class="mt-3">
        <h3 class="text-sm font-bold text-ink">{{ t('Custo por pessoa/entidade (total; meses: últimos 12)') }}</h3>
        <ul class="mt-1 space-y-1 text-sm text-ink">
          <li v-for="person in insights.person_costs.slice(0, 5)" :key="person.person_id" class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ person.name }}: {{ formatCents(-person.total) }} {{ t('no total') }} <span class="text-muted">({{ person.months.map((m) => `${m.month}: ${formatCents(-m.cost)}`).join(' · ') }})</span></span>
            <RouterLink to="/pessoas" class="shrink-0 text-xs font-medium text-accent underline" :aria-label="t('Abrir perfil de {0}', [person.name])">{{ t('Abrir perfil') }}</RouterLink>
          </li>
        </ul>
      </div>
      <p class="mt-3 text-sm">
        <UiButton variant="ghost" class="px-0 font-medium text-accent underline" @click="insightsService.exportAnnualCsv(selectedYear)">
          {{ t('Exportar CSV') }} {{ selectedYear }} {{ t('(para IRS/contabilidade)') }} · {{ t('Export CSV não encriptado: pede PIN.') }}
        </UiButton>
        <span class="text-muted"> {{ t('— exportação local genérica, não é documento fiscal oficial.') }}</span>
      </p>
    </UiCard>
  </details>
</template>
