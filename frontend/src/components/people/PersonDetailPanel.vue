<script setup>
// Detalhe do perfil: cabeçalho + resumo + movimentos + sugestões +
// dívidas/acertos (subcomponentes). Ações emitidas para a vista.
import { computed, ref } from 'vue';
import { Pencil, Trash2, PlusCircle, CheckCircle2, Link2, ChevronDown, ChevronUp } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import SuggestedMatchesCard from './SuggestedMatchesCard.vue';
import PersonSummaryCards from './PersonSummaryCards.vue';
import PersonTransactionsPanel from './PersonTransactionsPanel.vue';
import PersonDebtsHistory from './PersonDebtsHistory.vue';
import UiButton from '../ui/UiButton.vue';
import UiBadge from '../ui/UiBadge.vue';
import UiCard from '../ui/UiCard.vue';

const { t } = useI18n();
const props = defineProps({
  person: { type: Object, required: true },
  suggestionsBusy: { type: Boolean, default: false }
});
const emit = defineEmits([
  'edit-person', 'delete-person', 'open-link-transactions', 'edit-transaction',
  'unlink-transaction', 'new-debt', 'new-settlement', 'settle-debt',
  'accept-suggestion', 'accept-bulk-suggestions', 'delete-debt', 'delete-settlement'
]);
const showEntityDebts = ref(false);
const isEntity = computed(() => props.person.type === 'ENTITY');
const hasDebtHistory = computed(() =>
  (props.person.debts?.length || 0) > 0 || (props.person.settlements?.length || 0) > 0
);
const shouldDisplayDebtsBlock = computed(() => {
  if (!isEntity.value) return true;
  return hasDebtHistory.value || showEntityDebts.value;
});
</script>

<template>
  <div class="space-y-5">
    <!-- Cabeçalho -->
    <UiCard as="div" class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-xl font-bold text-ink">{{ person.name }}</h2>
          <UiBadge variant="neutral" :class="isEntity
              ? 'bg-warning-soft text-warning-ink border-warning-line'
              : 'bg-info-soft text-info-ink border-info-line'" class="font-semibold">
            {{ isEntity ? t('Entidade') : t('Pessoa') }}
          </UiBadge>
          <UiButton variant="icon" :aria-label="t('Editar perfil {0}', [person.name])" class="min-h-11 min-w-11 p-1 text-muted hover:text-ink-2" :title="t('Editar')" @click="emit('edit-person', person)">
            <Pencil class="w-4 h-4" />
          </UiButton>
          <UiButton variant="icon" :aria-label="t('Eliminar perfil {0}', [person.name])" class="min-h-11 min-w-11 p-1 text-muted hover:text-negative" :title="t('Eliminar')" @click="emit('delete-person', person)">
            <Trash2 class="w-4 h-4" />
          </UiButton>
        </div>
        <p v-if="person.match_keywords" class="text-xs text-muted mt-1">
{{ t('Palavras-chave:') }} <span class="font-medium text-ink-2">{{ person.match_keywords }}</span>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <UiButton variant="dark"
         
          class="inline-flex items-center gap-1.5 rounded-lg bg-inkbtn px-3 py-2 text-xs font-medium text-inkbtn-ink hover:bg-inkbtn-hover"
          @click="emit('open-link-transactions')"
        >
          <Link2 class="w-4 h-4 text-primary-bright" />
{{ t('Associar Movimentos') }} </UiButton>

        <UiButton
          v-if="!isEntity"
         
          class="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-medium text-ink-2 hover:bg-surface-2"
          @click="emit('new-debt')"
        >
          <PlusCircle class="w-4 h-4 text-accent" />
{{ t('Dívida Avulsa') }} </UiButton>

        <UiButton variant="primary"
          v-if="!isEntity"
         
          class="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover"
          @click="emit('new-settlement')"
        >
          <CheckCircle2 class="w-4 h-4" />
{{ t('Registar Acerto') }} </UiButton>
      </div>
    </UiCard>

    <p class="text-sm text-muted">{{ t('Todos os valores deste perfil são desde sempre (histórico completo).') }}</p>
    <PersonSummaryCards :person="person" :is-entity="isEntity" />
    <PersonTransactionsPanel
      :person="person"
      @open-link-transactions="emit('open-link-transactions')"
      @edit-transaction="emit('edit-transaction', $event)"
      @unlink-transaction="emit('unlink-transaction', $event)"
    />
    <!-- Sugestões Automáticas de Acertos (Pessoas) -->
    <SuggestedMatchesCard
      v-if="!isEntity"
      :suggestions="person.suggested_transactions"
      :busy="suggestionsBusy"
      @accept="emit('accept-suggestion', $event)"
      @accept-bulk="emit('accept-bulk-suggestions', $event)"
    />

    <!-- Botão colapsável opcional para Dívidas em Entidades -->
    <div v-if="isEntity && !hasDebtHistory" class="flex justify-end">
      <UiButton variant="ghost"
       
        class="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"
        :aria-expanded="showEntityDebts" @click="showEntityDebts = !showEntityDebts"
      >
        <component :is="showEntityDebts ? ChevronUp : ChevronDown" class="w-3.5 h-3.5" />
        {{ showEntityDebts ? t('Ocultar Dívidas & Acertos') : t('Mostrar Dívidas & Acertos (opcional)') }}
      </UiButton>
    </div>

    <PersonDebtsHistory
      v-if="shouldDisplayDebtsBlock"
      :person="person" :is-entity="isEntity"
      @new-debt="emit('new-debt')"
      @new-settlement="emit('new-settlement')"
      @settle-debt="emit('settle-debt', $event)"
      @delete-debt="emit('delete-debt', $event)"
      @delete-settlement="emit('delete-settlement', $event)"
    />
  </div>
</template>
