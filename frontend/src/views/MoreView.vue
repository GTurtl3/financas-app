<script setup>
// --- Imports ---
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { RouterLink } from 'vue-router';
import { Users, CalendarClock, Landmark, Target, TrendingUp, CreditCard, Calculator, Settings, ChevronRight, Upload } from 'lucide-vue-next';
import PageHeader from '../components/layout/PageHeader.vue';

// --- Variables ---
const groups = [
  {
    id: 'pessoas',
    title: 'Pessoas',
    items: [
      { to: '/pessoas', label: 'Perfis', description: 'Pessoas, entidades e saldos partilhados.', icon: Users }
    ]
  },
  {
    id: 'futuro',
    title: 'Futuro',
    items: [
      { to: '/planeamento', label: 'Planeamento', description: 'Recorrentes, faturas, orçamentos e previsão.', icon: CalendarClock },
      { to: '/patrimonio', label: 'Património', description: 'Bens, passivos e evolução do património.', icon: Landmark },
      { to: '/objetivos', label: 'Objetivos', description: 'Metas de poupança e contribuições.', icon: Target },
      { to: '/investimentos', label: 'Investimentos', description: 'Posições, preços e dividendos.', icon: TrendingUp },
      { to: '/creditos', label: 'Créditos', description: 'Empréstimos, prestações e amortização.', icon: CreditCard }
    ]
  },
  {
    id: 'dados-sistema',
    title: 'Dados e sistema',
    items: [
      { to: '/importar', label: 'Importar extrato', description: 'Extratos bancários e quarentena.', icon: Upload },
      { to: '/relatorios', label: 'Relatórios', description: 'Exportações e simuladores.', icon: Calculator },
      { to: '/manutencao', label: 'Backup e segurança', description: 'Backup, PIN, sessões e recuperação.', icon: Settings }
    ]
  }
];
</script>

<template>
  <div class="w-full space-y-8">
    <PageHeader
      :title="t('Mais')"
      :description="t('Áreas que usas menos vezes, agrupadas por tema.')"
    />

    <details v-for="group in groups" :key="group.title" class="group">
      <summary :id="`mais-${group.id}`" class="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold uppercase tracking-wide text-muted hover:bg-surface-2">
        {{ t(group.title) }}<ChevronRight class="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" />
      </summary>
      <ul class="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        <li v-for="item in group.items" :key="item.to">
          <RouterLink :to="item.to" class="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <component :is="item.icon" class="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-ink">{{ t(item.label) }}</span>
              <span class="block text-sm text-muted">{{ t(item.description) }}</span>
            </span>
            <ChevronRight class="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
          </RouterLink>
        </li>
      </ul>
    </details>
  </div>
</template>
