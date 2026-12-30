<script setup>
// --- Imports ---
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { RouterLink } from 'vue-router';
import { BarChart3, Users, CalendarClock, Landmark, Target, TrendingUp, CreditCard, Calculator, Settings, ChevronRight } from 'lucide-vue-next';
import PageHeader from '../components/layout/PageHeader.vue';

// --- Variables ---
// Avançado: tudo o que não é o dia a dia (Início/Movimentos/Organizar),
// numa lista única e visível — sem gavetas fechadas nem entradas duplicadas.
const groups = [
  {
    id: 'analise-pessoas',
    title: 'Análise e pessoas',
    items: [
      { to: '/estatisticas', label: 'Análise', description: 'Entradas, despesas e categorias por período.', icon: BarChart3 },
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
      { to: '/relatorios', label: 'Relatórios', description: 'Exportações e simuladores.', icon: Calculator },
      { to: '/manutencao', label: 'Sistema', description: 'Backup, PIN, sessões e recuperação.', icon: Settings }
    ]
  }
];
</script>

<template>
  <div class="w-full space-y-8">
    <PageHeader
      :title="t('Avançado')"
      :description="t('Áreas que usas menos vezes. O dia a dia está em Início, Movimentos e Organizar.')"
    />

    <section v-for="group in groups" :key="group.id" :aria-labelledby="`avancado-${group.id}`">
      <h2 :id="`avancado-${group.id}`" class="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
        {{ t(group.title) }}
      </h2>
      <ul class="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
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
    </section>
  </div>
</template>
