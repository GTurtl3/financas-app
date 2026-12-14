<script setup>
// Imports
import { ref } from 'vue';
import { Sparkles, Layers, Wand2, UserSearch } from 'lucide-vue-next';
import { automationService } from '../../services/automationService.js';
import { transactionService } from '../../services/transactionService.js';
import UncategorizedGroupsModal from '../transactions/UncategorizedGroupsModal.vue';
import DiscoverProfilesModal from '../people/DiscoverProfilesModal.vue';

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
  runningOrganize.value = true;
  try {
    const res = await automationService.autoOrganize();
    const totalCat = res.rulesApplied + res.autoCategorized;
    emit(
      'success',
      `Auto-organização concluída: ${totalCat} categorizados, ${res.tagsAdded || 0} tag(s), ${res.profilesCreated} perfil(is) criados, ${res.transactionsLinkedToProfiles} movimento(s) associados e ${res.transfersLinked} transferência(s) ligadas.`
    );
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  } finally {
    runningOrganize.value = false;
  }
}

async function handleAutoLinkTransfers() {
  runningAutoLink.value = true;
  try {
    const res = await transactionService.autoLinkTransfers();
    emit(
      'success',
      res.linkedPairsCount > 0
        ? `Foram emparelhados ${res.linkedPairsCount} par(es) de transferências internas.`
        : 'Nenhum novo par de transferências internas encontrado.'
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
  emit('success', `Criado(s) ${count} novo(s) perfil(is) a partir dos extratos.`);
  emit('refresh');
}
</script>

<template>
  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
          <Sparkles class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-slate-900">Auto-Organizar Tudo (1 Clique)</h3>
          <p class="text-xs text-slate-600 mt-1">
            Aplica Regras 2.0 (não-destrutivo), categoriza entidades PT conhecidas, adiciona #MBWAY, deteta pessoas, associa movimentos e liga transferências internas.
          </p>
        </div>
      </div>
      <button
        type="button"
        :disabled="runningOrganize"
        class="w-full min-h-[44px] rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
        @click="handleAutoOrganize"
      >
        {{ runningOrganize ? 'A executar...' : 'Executar Auto-Organizar Tudo' }}
      </button>
    </div>

    <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
          <Layers class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-slate-900">Categorizar Backlog por Grupos</h3>
          <p class="text-xs text-slate-600 mt-1">
            Agrupa movimentos sem categoria por entidade para limpar centenas de registos em poucos cliques com criação de regra e entidade.
          </p>
        </div>
      </div>
      <button
        type="button"
        class="w-full min-h-[44px] rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm font-semibold hover:bg-amber-100"
        @click="showGroupsModal = true"
      >
        Abrir Categorização por Grupos
      </button>
    </div>

    <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
          <Wand2 class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-slate-900">Auto-ligar Transferências Internas</h3>
          <p class="text-xs text-slate-600 mt-1">
            Procura movimentos em contas diferentes (Santander ↔ Revolut) com o mesmo valor, sinais opostos e ±2 dias de diferença.
          </p>
        </div>
      </div>
      <button
        type="button"
        :disabled="runningAutoLink"
        class="w-full min-h-[44px] rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-800 text-sm font-semibold hover:bg-indigo-100 disabled:opacity-50"
        @click="handleAutoLinkTransfers"
      >
        {{ runningAutoLink ? 'A procurar pares...' : 'Procurar e Ligar Pares' }}
      </button>
    </div>

    <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-lg bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
          <UserSearch class="w-5 h-5" />
        </div>
        <div>
          <h3 class="text-sm font-bold text-slate-900">Detetar Perfis nos Movimentos</h3>
          <p class="text-xs text-slate-600 mt-1">
            Analisa descrições dos extratos para sugerir novas Pessoas e Entidades comerciais em lote.
          </p>
        </div>
      </div>
      <button
        type="button"
        class="w-full min-h-[44px] rounded-lg border border-sky-300 bg-sky-50 text-sky-900 text-sm font-semibold hover:bg-sky-100"
        @click="showDiscoverModal = true"
      >
        Abrir Detetor de Perfis
      </button>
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