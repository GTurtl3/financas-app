<script setup>
// Organizar: 1 ação principal encadeia o pipeline existente (regras/
// entidades -> motor calibrado -> preview do lote ≥70%); as ferramentas
// internas vivem em "Avançado". Sem cartões do pipeline na vista principal.
import { ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { Sparkles, Layers, Wand2, UserSearch, Settings2 } from 'lucide-vue-next';
import { automationService } from '../../services/automationService.js';
import { UiButton, UiCard } from '../ui/index.js';
import UncategorizedGroupsModal from '../transactions/UncategorizedGroupsModal.vue';
import DiscoverProfilesModal from '../people/DiscoverProfilesModal.vue';
import OrganizationSuggestions from './OrganizationSuggestions.vue';
import InternalTransfersModal from '../transactions/InternalTransfersModal.vue';
import TriageQueues from './TriageQueues.vue';
import ExceptionsPanel from './ExceptionsPanel.vue';
import CategoryRecommendations from './CategoryRecommendations.vue';
import { confirmDialog } from '../../services/confirmDialog.js';

const { t } = useI18n();
defineProps({
  categories: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['success', 'error', 'refresh', 'navigate']);

const phase = ref(''); // '' | 'regras' | 'motor' | 'lote'
const showTransfersModal = ref(false);
const showGroupsModal = ref(false);
const showDiscoverModal = ref(false);
const advancedOpen = ref(false);
const exceptionsRef = ref(null);
const recommendationsRef = ref(null);

// Main Logic
async function applyRules() {
  const res = await automationService.autoOrganize();
  const totalCat = res.rulesApplied + res.autoCategorized;
  emit('success', t('Auto-organização concluída: {0} categorizados, {1} tag(s), {2} perfil(is) criados, {3} movimento(s) associados e {4} transferência(s) ligadas.',
    [totalCat, res.tagsAdded || 0, res.profilesCreated, res.transactionsLinkedToProfiles, res.transfersLinked]));
  emit('refresh');
  return res;
}

async function handleAutoOrganize() {
  if (phase.value) return;
  if (!await confirmDialog(t('Aplicar agora as regras explícitas e entidades conhecidas a movimentos sem categoria, criar/associar perfis e ligar transferências internas? Heurísticas incertas continuam como sugestões para confirmares abaixo.'))) return;
  phase.value = 'regras';
  try {
    await applyRules();
    phase.value = 'motor';
    const motor = await exceptionsRef.value?.runCalibrated(false);
    // Lote grande pede confirmação no modal do motor; o preview ≥70%
    // só abre depois, para não empilhar decisões.
    if (motor?.status !== 'NEEDS_CONFIRMATION') {
      phase.value = 'lote';
      await exceptionsRef.value?.openBatchReview();
    }
  } catch (error) {
    emit('error', error.message);
  } finally {
    phase.value = '';
  }
}

async function handleRulesOnly() {
  if (phase.value) return;
  if (!await confirmDialog(t('Aplicar agora as regras explícitas e entidades conhecidas a movimentos sem categoria, criar/associar perfis e ligar transferências internas? Heurísticas incertas continuam como sugestões para confirmares abaixo.'))) return;
  phase.value = 'regras';
  try { await applyRules(); await exceptionsRef.value?.load(); }
  catch (error) { emit('error', error.message); }
  finally { phase.value = ''; }
}

function handleProfilesCreated(count) {
  showDiscoverModal.value = false;
  emit('success', t('Criado(s) {0} novo(s) perfil(is) a partir dos extratos.', [count]));
  emit('refresh');
}

const phaseLabel = () => ({
  regras: t('A aplicar regras e entidades…'),
  motor: t('A correr o motor calibrado…'),
  lote: t('A preparar sugestões para reveres…')
}[phase.value] || t('Organizar automaticamente'));
</script>

<template>
  <div class="space-y-4">
    <UiCard class="rise-in">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="min-w-0">
          <h3 class="text-base font-bold text-ink">{{ t('Organizar automaticamente') }}</h3>
          <p class="mt-1 max-w-xl text-xs text-muted">
            {{ t('Regras, entidades e motor calibrado numa só passagem. O que for incerto fica para confirmares em lote ou nas exceções — nada incerto é aplicado às cegas.') }}
          </p>
        </div>
        <UiButton variant="primary" :loading="Boolean(phase)" @click="handleAutoOrganize">
          <Sparkles class="h-5 w-5" /> {{ phaseLabel() }}
        </UiButton>
      </div>
      <details class="mt-4 border-t border-line pt-3">
        <summary class="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <Settings2 class="h-4 w-4" /> {{ t('Avançado') }}
        </summary>
        <div class="mt-2 flex flex-wrap gap-2">
          <UiButton variant="secondary" :loading="phase === 'regras'" @click="handleRulesOnly">
            {{ t('Aplicar regras explícitas') }}
          </UiButton>
          <UiButton variant="secondary" @click="showGroupsModal = true">
            <Layers class="h-4 w-4" /> {{ t('Categorizar Backlog por Grupos') }}
          </UiButton>
          <UiButton variant="secondary" @click="showTransfersModal = true">
            <Wand2 class="h-4 w-4" /> {{ t('Auto-ligar Transferências Internas') }}
          </UiButton>
          <UiButton variant="secondary" @click="showDiscoverModal = true">
            <UserSearch class="h-4 w-4" /> {{ t('Detetar Perfis nos Movimentos') }}
          </UiButton>
        </div>
      </details>
    </UiCard>

    <CategoryRecommendations ref="recommendationsRef" @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" />
    <ExceptionsPanel ref="exceptionsRef" :categories="categories"
      @success="emit('success', $event)" @error="emit('error', $event)"
      @refresh="recommendationsRef?.load(); emit('refresh')" />
    <details class="rounded-xl border border-line bg-surface p-4" @toggle="advancedOpen = $event.target.open">
      <summary class="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
        <Settings2 class="h-4 w-4" /> {{ t('Avançado: triagem e sugestões detalhadas') }}
      </summary>
      <p class="mt-1 text-xs text-muted">{{ t('Filas detalhadas e enriquecimento opcional. Não duplicam a ação principal nem o contador do badge.') }}</p>
      <div v-if="advancedOpen" class="mt-4 space-y-4">
        <TriageQueues :categories="categories" :accounts="accounts"
          @success="emit('success', $event)" @error="emit('error', $event)"
          @refresh="emit('refresh')" @navigate="emit('navigate', $event)" />
        <OrganizationSuggestions
          @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" />
      </div>
    </details>

    <UncategorizedGroupsModal v-if="showGroupsModal" :open="showGroupsModal" :categories="categories"
      @close="showGroupsModal = false" @applied="emit('refresh')" />
    <DiscoverProfilesModal v-if="showDiscoverModal" :open="showDiscoverModal"
      @close="showDiscoverModal = false" @created="handleProfilesCreated" />
    <InternalTransfersModal v-if="showTransfersModal" @close="showTransfersModal = false"
      @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" />
  </div>
</template>
