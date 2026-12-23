<script setup>
// Onboarding leve do Início vazio: 3 passos com links, sem bloquear —
// pode ser ignorado (dismiss) e a navegação fica sempre disponível.
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { ArrowLeftRight, Layers, UploadCloud, X } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import UiBadge from '../ui/UiBadge.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
const { t } = useI18n();
defineEmits(['dismiss']);

const steps = computed(() => [
  {
    icon: UploadCloud,
    title: t('Importa o primeiro extrato'),
    description: t('Traz os movimentos do banco (CSV ou PDF) para a conta certa.'),
    to: '/importar',
    cta: t('Importar extrato'),
    primary: true
  },
  {
    icon: ArrowLeftRight,
    title: t('Ligar transferências'),
    description: t('Emparelha saídas e entradas entre as tuas contas para não contarem como despesa e entrada.'),
    to: '/organizar',
    cta: t('Rever transferências'),
    primary: false
  },
  {
    icon: Layers,
    title: t('Organizar os 10 maiores grupos'),
    description: t('Categoriza primeiro os grupos sem categoria com mais movimentos — o resto fica mais fácil.'),
    to: '/movimentos?uncategorized=true',
    cta: t('Ver sem categoria'),
    primary: false
  }
]);
</script>

<template>
  <UiCard as="section" aria-labelledby="onboarding-titulo" class="space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div>
        <h2 id="onboarding-titulo" class="text-base font-semibold text-ink">{{ t('Primeiros passos') }}</h2>
        <p class="mt-1 text-sm text-muted">
          {{ t('Três passos para pôr as finanças em ordem. Podes ignorar e explorar à vontade.') }}
        </p>
      </div>
      <UiButton variant="icon" class="-mr-2 -mt-2 shrink-0"
        :aria-label="t('Ignorar por agora')" :title="t('Ignorar por agora')"
        @click="$emit('dismiss')">
        <X class="h-5 w-5" aria-hidden="true" />
      </UiButton>
    </div>

    <ol class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <li v-for="(step, index) in steps" :key="step.title"
        class="flex flex-col gap-2 rounded-xl border border-line bg-surface-2 p-4">
        <div class="flex items-center justify-between gap-2">
          <component :is="step.icon" class="h-5 w-5 text-accent" aria-hidden="true" />
          <UiBadge variant="accent">{{ t('Passo {0} de {1}', [index + 1, steps.length]) }}</UiBadge>
        </div>
        <h3 class="text-sm font-semibold text-ink">{{ step.title }}</h3>
        <p class="flex-1 text-sm text-muted">{{ step.description }}</p>
        <RouterLink :to="step.to" :class="step.primary ? 'btn-primary' : 'btn-secondary'">
          {{ step.cta }}
        </RouterLink>
      </li>
    </ol>

    <div class="flex flex-wrap items-center gap-2">
      <RouterLink to="/movimentos" class="btn-ghost">{{ t('Ver movimentos') }}</RouterLink>
      <UiButton variant="ghost" @click="$emit('dismiss')">{{ t('Ignorar por agora') }}</UiButton>
    </div>
  </UiCard>
</template>
