<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { Sparkles, Layers, Wand2, UserSearch } from 'lucide-vue-next';
import { automationService } from '../../services/automationService.js';
import UncategorizedGroupsModal from '../transactions/UncategorizedGroupsModal.vue';
import DiscoverProfilesModal from '../people/DiscoverProfilesModal.vue';
import OrganizationSuggestions from './OrganizationSuggestions.vue';
import InternalTransfersModal from '../transactions/InternalTransfersModal.vue';
import TriageQueues from './TriageQueues.vue';
import ExceptionsPanel from './ExceptionsPanel.vue';

// Props & Emits
defineProps({
  categories: { type: Array, default: () => [] },
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['success', 'error', 'refresh', 'navigate']);

// Variables
const runningOrganize = ref(false);
const showTransfersModal = ref(false);
const showGroupsModal = ref(false);
const showDiscoverModal = ref(false);
// Barra sticky adaptativa: cartões no topo, linha compacta ao deslizar.
const sentinelEl = ref(null);
const compactBar = ref(false);
const cardsExpanded = ref(false);
let sentinelObserver = null;
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || !sentinelEl.value) return;
  sentinelObserver = new IntersectionObserver(([entry]) => {
    compactBar.value = !entry.isIntersecting;
    if (!compactBar.value) cardsExpanded.value = false;
  });
  sentinelObserver.observe(sentinelEl.value);
});
onBeforeUnmount(() => sentinelObserver?.disconnect());
// Expandir volta ao topo: cartões expandidos nunca são sticky/sobrepostos.
function expandCards() {
  cardsExpanded.value = false;
  sentinelEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Main Logic
async function handleAutoOrganize() {
  if (runningOrganize.value) return;
  if (!window.confirm(t('Aplicar agora as regras explícitas e entidades conhecidas a movimentos sem categoria, criar/associar perfis e ligar transferências internas? Heurísticas incertas continuam como sugestões para confirmares abaixo.'))) return;
  runningOrganize.value = true;
  try {
    const res = await automationService.autoOrganize();
    const totalCat = res.rulesApplied + res.autoCategorized;
    emit(
      'success',
      t('Auto-organização concluída: {0} categorizados, {1} tag(s), {2} perfil(is) criados, {3} movimento(s) associados e {4} transferência(s) ligadas.', [totalCat, res.tagsAdded || 0, res.profilesCreated, res.transactionsLinkedToProfiles, res.transfersLinked])
    );
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  } finally {
    runningOrganize.value = false;
  }
}

function handleProfilesCreated(count) {
  showDiscoverModal.value = false;
  emit('success', t('Criado(s) {0} novo(s) perfil(is) a partir dos extratos.', [count]));
  emit('refresh');
}
</script>

<template>
  <div class="space-y-4"><div ref="sentinelEl" aria-hidden="true" class="h-px"></div><div v-if="compactBar" class="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-app/95 p-2 shadow-md backdrop-blur"><button type="button" class="min-h-11 rounded-lg bg-inkbtn px-3 text-sm font-semibold text-inkbtn-ink" :disabled="runningOrganize" @click="handleAutoOrganize">{{ t('Aplicar regras explícitas') }}</button><button type="button" class="min-h-11 rounded-lg border border-warning-line bg-warning-soft px-3 text-sm font-semibold text-warning-ink" @click="showGroupsModal = true">{{ t('Categorizar Backlog por Grupos') }}</button><button type="button" class="min-h-11 rounded-lg border border-accent-line bg-accent-soft px-3 text-sm font-semibold text-accent" @click="showTransfersModal = true">{{ t('Rever e Ligar Pares') }}</button><button type="button" class="min-h-11 rounded-lg border border-info-line bg-info-soft px-3 text-sm font-semibold text-info-ink" @click="showDiscoverModal = true">{{ t('Detetar Perfis nos Movimentos') }}</button><button type="button" class="min-h-11 rounded-lg px-3 text-sm font-semibold text-ink hover:bg-surface-2" @click="expandCards">{{ t('Expandir cartões') }}</button></div><div v-else class="grid grid-cols-1 gap-2 rounded-2xl bg-app/95 p-2 shadow-md backdrop-blur md:grid-cols-2 xl:grid-cols-4">
    <div class="bg-surface rounded-xl border border-line p-3 shadow-xs flex flex-col justify-between gap-2">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-inkbtn text-primary-bright flex items-center justify-center shrink-0">
          <Sparkles class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Aplicar regras explícitas') }}</h3>
          <p class="mt-1 hidden text-xs text-muted 2xl:block">
{{ t('Aplica apenas regras explícitas criadas por ti. Heurísticas aparecem abaixo como sugestões para confirmares.') }} </p>
        </div>
      </div>
      <button
        type="button"
        :disabled="runningOrganize"
        class="w-full min-h-[44px] rounded-lg bg-inkbtn text-inkbtn-ink text-sm font-semibold hover:bg-inkbtn-hover"
        @click="handleAutoOrganize"
      >
        {{ runningOrganize ? t('A executar...') : t('Aplicar regras explícitas') }}
      </button>
    </div>

    <div class="bg-surface rounded-xl border border-line p-3 shadow-xs flex flex-col justify-between gap-2">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-warning-soft text-warning-ink flex items-center justify-center shrink-0">
          <Layers class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Categorizar Backlog por Grupos') }}</h3>
          <p class="mt-1 hidden text-xs text-muted 2xl:block">
{{ t('Agrupa movimentos sem categoria por entidade para limpar centenas de registos em poucos cliques com criação de regra e entidade.') }} </p>
        </div>
      </div>
      <button
        type="button"
        class="w-full min-h-[44px] rounded-lg border border-warning-line bg-warning-soft text-warning-ink text-sm font-semibold hover:bg-warning-soft"
        @click="showGroupsModal = true"
      >
{{ t('Abrir Categorização por Grupos') }} </button>
    </div>

    <div class="bg-surface rounded-xl border border-line p-3 shadow-xs flex flex-col justify-between gap-2">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
          <Wand2 class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Auto-ligar Transferências Internas') }}</h3>
          <p class="mt-1 hidden text-xs text-muted 2xl:block">
{{ t('Procura movimentos em contas diferentes (Santander ↔ Revolut) com o mesmo valor, sinais opostos e ±2 dias de diferença.') }} </p>
        </div>
      </div>
      <button
        type="button"
        
        class="w-full min-h-[44px] rounded-lg border border-accent-line bg-accent-soft text-accent text-sm font-semibold hover:bg-accent-soft"
        @click="showTransfersModal = true"
      >
        {{ t('Rever e Ligar Pares') }}
      </button>
    </div>

    <div class="bg-surface rounded-xl border border-line p-3 shadow-xs flex flex-col justify-between gap-2">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-info-soft text-info flex items-center justify-center shrink-0">
          <UserSearch class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Detetar Perfis nos Movimentos') }}</h3>
          <p class="mt-1 hidden text-xs text-muted 2xl:block">
{{ t('Analisa descrições dos extratos para sugerir novas Pessoas e Entidades comerciais em lote.') }} </p>
        </div>
      </div>
      <button
        type="button"
        class="w-full min-h-[44px] rounded-lg border border-info-line bg-info-soft text-info-ink text-sm font-semibold hover:bg-info-soft"
        @click="showDiscoverModal = true"
      >
{{ t('Abrir Detetor de Perfis') }} </button>
    </div>

    </div>
    <ExceptionsPanel :categories="categories" @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" /><TriageQueues :categories="categories" :accounts="accounts" @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" @navigate="emit('navigate', $event)" /><OrganizationSuggestions @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" />
    <UncategorizedGroupsModal
      :open="showGroupsModal"
      :categories="categories"
      @close="showGroupsModal = false"
      @applied="emit('refresh')"
    />

    <DiscoverProfilesModal
      :open="showDiscoverModal"
      @close="showDiscoverModal = false"
      @created="handleProfilesCreated"
    />
  </div>
  <InternalTransfersModal v-if="showTransfersModal" @close="showTransfersModal = false"
    @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" />
</template>
