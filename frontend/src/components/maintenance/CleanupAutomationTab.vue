<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { ref } from 'vue';
import { Sparkles, Layers, Wand2, UserSearch } from 'lucide-vue-next';
import { automationService } from '../../services/automationService.js';
import { transactionService } from '../../services/transactionService.js';
import UncategorizedGroupsModal from '../transactions/UncategorizedGroupsModal.vue';
import DiscoverProfilesModal from '../people/DiscoverProfilesModal.vue';
import OrganizationSuggestions from './OrganizationSuggestions.vue';

// Props & Emits
defineProps({
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['success', 'error', 'refresh']);

// Variables
const runningOrganize = ref(false);
const runningAutoLink = ref(false);
const showGroupsModal = ref(false);
const showDiscoverModal = ref(false);

// Main Logic
async function handleAutoOrganize() {
  if (runningOrganize.value) return;
  if (!window.confirm(t('Aplicar agora as regras explícitas e entidades conhecidas a movimentos sem categoria, criar/associar perfis e ligar transferências internas? Heurísticas incertas continuam como sugestões para confirmares acima.'))) return;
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

async function handleAutoLinkTransfers() {
  if (runningAutoLink.value) return;
  if (!window.confirm(t('Procurar e ligar automaticamente pares de transferências internas (mesmo valor, sinais opostos, contas diferentes)? Os movimentos ligados deixam de contar como entrada/despesa.'))) return;
  runningAutoLink.value = true;
  try {
    const res = await transactionService.autoLinkTransfers();
    emit(
      'success',
      res.linkedPairsCount > 0
        ? t('Foram emparelhados {0} par(es) de transferências internas.', [res.linkedPairsCount])
        : t('Nenhum novo par de transferências internas encontrado.')
    );
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  } finally {
    runningAutoLink.value = false;
  }
}

function handleProfilesCreated(count) {
  showDiscoverModal.value = false;
  emit('success', t('Criado(s) {0} novo(s) perfil(is) a partir dos extratos.', [count]));
  emit('refresh');
}
</script>

<template>
  <div class="space-y-4"><OrganizationSuggestions @success="emit('success', $event)" @error="emit('error', $event)" @refresh="emit('refresh')" /><div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-inkbtn text-primary-bright flex items-center justify-center shrink-0">
          <Sparkles class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Aplicar regras explícitas') }}</h3>
          <p class="text-xs text-muted mt-1">
{{ t('Aplica apenas regras explícitas criadas por ti. Heurísticas aparecem acima como sugestões para confirmares.') }} </p>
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

    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-warning-soft text-warning-ink flex items-center justify-center shrink-0">
          <Layers class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Categorizar Backlog por Grupos') }}</h3>
          <p class="text-xs text-muted mt-1">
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

    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
          <Wand2 class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Auto-ligar Transferências Internas') }}</h3>
          <p class="text-xs text-muted mt-1">
{{ t('Procura movimentos em contas diferentes (Santander ↔ Revolut) com o mesmo valor, sinais opostos e ±2 dias de diferença.') }} </p>
        </div>
      </div>
      <button
        type="button"
        :disabled="runningAutoLink"
        class="w-full min-h-[44px] rounded-lg border border-accent-line bg-accent-soft text-accent text-sm font-semibold hover:bg-accent-soft"
        @click="handleAutoLinkTransfers"
      >
        {{ runningAutoLink ? t('A procurar pares...') : t('Procurar e Ligar Pares') }}
      </button>
    </div>

    <div class="bg-surface rounded-xl border border-line p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-info-soft text-info flex items-center justify-center shrink-0">
          <UserSearch class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-ink">{{ t('Detetar Perfis nos Movimentos') }}</h3>
          <p class="text-xs text-muted mt-1">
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
</template>