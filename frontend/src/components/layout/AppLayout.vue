<script setup>
// Imports
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Settings } from 'lucide-vue-next';
import AppSidebar from './AppSidebar.vue';
import MobileBottomNav from './MobileBottomNav.vue';
import TransactionFormModal from '../transactions/TransactionFormModal.vue';
import { importService } from '../../services/importService.js';
import { accountService } from '../../services/accountService.js';
import { categoryService } from '../../services/categoryService.js';
import { transactionService } from '../../services/transactionService.js';

// Variables
const route = useRoute();
const quarantineCount = ref(0);
const showQuickAddModal = ref(false);
const quickAccounts = ref([]);
const quickCategories = ref([]);
const quickToast = ref('');

const pageTitle = computed(() => route.meta?.title || 'FinançasApp');

// Helper Methods
async function refreshQuarantineCount() {
  try {
    const res = await importService.getQuarantineCount();
    quarantineCount.value = res.pending || 0;
  } catch {
    quarantineCount.value = 0;
  }
}

async function openQuickAdd() {
  try {
    const [accs, cats] = await Promise.all([
      accountService.getAll(),
      categoryService.getAll()
    ]);
    quickAccounts.value = accs;
    quickCategories.value = cats;
    showQuickAddModal.value = true;
  } catch {
    showQuickAddModal.value = false;
  }
}

async function handleSaveQuickTransaction({ payload }) {
  await transactionService.create(payload);
  showQuickAddModal.value = false;
  window.dispatchEvent(new Event('transactions-updated'));
  quickToast.value = 'Movimento registado com sucesso.';
  setTimeout(() => { quickToast.value = ''; }, 3500);
}

// Lifecycle
onMounted(() => {
  refreshQuarantineCount();
  window.addEventListener('quarantine-updated', refreshQuarantineCount);
});

onUnmounted(() => {
  window.removeEventListener('quarantine-updated', refreshQuarantineCount);
});

watch(() => route.fullPath, refreshQuarantineCount);
</script>

<template>
  <div class="h-screen overflow-hidden flex flex-col md:flex-row bg-slate-50">
    <!-- Cabeçalho Compacto Mobile -->
    <header class="md:hidden shrink-0 h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between z-30">
      <span class="text-base font-bold text-slate-900">{{ pageTitle }}</span>

      <RouterLink
        to="/manutencao"
        aria-label="Centro de Manutenção"
        class="relative min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100"
      >
        <Settings class="w-5 h-5" />
        <span
          v-if="quarantineCount > 0"
          class="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full bg-amber-400 text-slate-950 flex items-center justify-center"
        >
          {{ quarantineCount }}
        </span>
      </RouterLink>
    </header>

    <!-- Sidebar Desktop -->
    <AppSidebar :quarantine-count="quarantineCount" />

    <!-- Conteúdo Principal -->
    <main class="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 lg:p-8 pb-24 md:pb-8">
      <div class="max-w-7xl mx-auto">
        <div
          v-if="quickToast"
          class="mb-4 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-sm font-medium shadow-sm"
        >
          {{ quickToast }}
        </div>
        <slot />
      </div>
    </main>

    <!-- Barra Inferior Mobile -->
    <MobileBottomNav @quick-add="openQuickAdd" />

    <!-- Modal Rápido do botão '+' Mobile -->
    <TransactionFormModal
      :open="showQuickAddModal"
      :transaction="null"
      :accounts="quickAccounts"
      :categories="quickCategories"
      @close="showQuickAddModal = false"
      @save="handleSaveQuickTransaction"
    />
  </div>
</template>