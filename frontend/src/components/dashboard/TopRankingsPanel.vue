<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { formatCents } from '../../utils/formatters.js';

// Props
const props = defineProps({
  topCategories: { type: Array, default: () => [] },
  topProfiles: { type: Array, default: () => [] }
});

// Variables
const maxProfileVolume = computed(() => {
  if (props.topProfiles.length === 0) return 1;
  return Math.max(
    1,
    ...props.topProfiles.map((p) => Math.abs(p.total_spent) + Math.abs(p.total_received))
  );
});

// Helper Methods
function getProfileBarPercent(profile) {
  const volume = Math.abs(profile.total_spent) + Math.abs(profile.total_received);
  return Math.min(100, Math.round((volume / maxProfileVolume.value) * 100));
}
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
    <!-- Top 5 Categorias de Despesa -->
    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-semibold text-ink">{{ t('Top 5 Categorias (Despesa)') }}</h2>
        <RouterLink to="/estatisticas" class="text-xs font-semibold text-positive hover:underline">
{{ t('Ver análise →') }} </RouterLink>
      </div>

      <div v-if="topCategories.length === 0" class="py-6 text-sm text-muted text-center">
{{ t('Sem despesas registadas neste mês.') }} </div>

      <div v-else class="space-y-3">
        <div v-for="cat in topCategories" :key="cat.category_name" class="space-y-1">
          <div class="flex items-center justify-between text-xs gap-2">
            <span class="font-semibold text-ink-2 truncate flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ backgroundColor: cat.category_color }"></span>
              {{ cat.category_name }}
            </span>
            <span class="whitespace-nowrap text-ink-2 font-semibold">
              {{ formatCents(cat.total_amount) }}
              <span class="text-muted font-normal">({{ cat.percentage }}%)</span>
            </span>
          </div>
          <div class="w-full h-2 rounded-full bg-surface-2 overflow-hidden">
            <div
              class="h-full rounded-full transition-all"
              :style="{ width: `${cat.percentage}%`, backgroundColor: cat.category_color || '#64748B' }"
            ></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Top 5 Perfis & Entidades -->
    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-semibold text-ink">{{ t('Top 5 Perfis & Entidades') }}</h2>
        <RouterLink to="/pessoas" class="text-xs font-semibold text-positive hover:underline">
{{ t('Ver perfis →') }} </RouterLink>
      </div>

      <div v-if="topProfiles.length === 0" class="py-6 text-sm text-muted text-center">
{{ t('Sem movimentos associados a perfis neste mês.') }} </div>

      <div v-else class="space-y-3">
        <div v-for="prof in topProfiles" :key="prof.person_id" class="space-y-1">
          <div class="flex items-center justify-between text-xs gap-2">
            <span class="font-semibold text-ink-2 truncate flex items-center gap-1.5">
              {{ prof.name }}
              <span
                class="px-1.5 py-0.5 rounded text-xs font-semibold"
                :class="prof.type === 'ENTITY' ? 'bg-warning-soft text-warning-ink' : 'bg-info-soft text-info'"
              >
                {{ prof.type === 'ENTITY' ? t('Entidade') : t('Pessoa') }}
              </span>
            </span>
            <span class="whitespace-nowrap font-semibold" :class="prof.net_flow >= 0 ? 'text-positive' : 'text-ink'">
              {{ formatCents(prof.net_flow) }}
              <span class="text-muted font-normal">({{ prof.transaction_count }} {{ t('mov.)') }}</span>
            </span>
          </div>
          <div class="w-full h-2 rounded-full bg-surface-2 overflow-hidden">
            <div
              class="h-full rounded-full transition-all"
              :class="prof.net_flow >= 0 ? 'bg-positive' : 'bg-faint'"
              :style="{ width: `${getProfileBarPercent(prof)}%` }"
            ></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>