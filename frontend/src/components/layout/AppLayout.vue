<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { Settings, CalendarClock } from 'lucide-vue-next';
import AppSidebar from './AppSidebar.vue';
import LanguageSwitcher from './LanguageSwitcher.vue';
import MobileBottomNav from './MobileBottomNav.vue';
import ShortcutHelp from './ShortcutHelp.vue';
import { navItems } from './navItems.js';
import TransactionFormModal from '../transactions/TransactionFormModal.vue';
import { importService } from '../../services/importService.js';
import { accountService } from '../../services/accountService.js';
import { categoryService } from '../../services/categoryService.js';
import { transactionService } from '../../services/transactionService.js';
import { personService } from '../../services/personService.js';
import { tagService } from '../../services/tagService.js';

// Variables
const route = useRoute();
const router = useRouter();
const recentRoutes = ref([]);
const quarantineCount = ref(0);
const showQuickAddModal = ref(false);
const quickAccounts = ref([]);
const quickCategories = ref([]);
const quickPeople = ref([]);
const quickTags = ref([]);
const quickToast = ref('');
let quickToastTimer = null;

const pageTitle = computed(() => route.meta?.title || t('FinançasApp'));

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
    const [accs, cats, ppl, tgs] = await Promise.all([
      accountService.getAll(),
      categoryService.getAll(),
      personService.getAll(),
      tagService.getAll()
    ]);
    quickAccounts.value = accs;
    quickCategories.value = cats;
    quickPeople.value = ppl;
    quickTags.value = tgs;
    showQuickAddModal.value = true;
  } catch {
    showQuickAddModal.value = false;
  }
}

async function handleSaveQuickTransaction({ payload }) {
  await transactionService.create(payload);
  showQuickAddModal.value = false;
  window.dispatchEvent(new Event('transactions-updated'));
  quickToast.value = t('Movimento registado com sucesso.');
  clearTimeout(quickToastTimer);
  quickToastTimer = setTimeout(() => { quickToast.value = ''; }, 3500);
}

function isTypingTarget(target) {
  return target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);
}
function rememberRoute(path) {
  const item = navItems.find((nav) => nav.to === path);
  if (!item) return;
  recentRoutes.value = [item, ...recentRoutes.value.filter((nav) => nav.to !== path)].slice(0, 3);
  try { localStorage.setItem('financas-recent-routes', JSON.stringify(recentRoutes.value.map((nav) => nav.to))); } catch { /* opcional */ }
}
function loadRecentRoutes() {
  try {
    const paths = JSON.parse(localStorage.getItem('financas-recent-routes') || '[]');
    recentRoutes.value = paths.map((path) => navItems.find((nav) => nav.to === path)).filter(Boolean).slice(0, 3);
  } catch { recentRoutes.value = []; }
}
function onGlobalShortcut(event) {
  if (isTypingTarget(event.target)) return;
  if (event.key === '?' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    document.querySelector('[aria-label="' + t('Ajuda e atalhos de teclado') + '"]')?.click();
    return;
  }
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key.toLowerCase() === 'n') { event.preventDefault(); openQuickAdd(); return; }
  const index = Number(event.key) - 1;
  if (navItems[index]) { event.preventDefault(); router.push(navItems[index].to); }
}

// Lifecycle
onMounted(() => {
  refreshQuarantineCount();
  loadRecentRoutes();
  rememberRoute(route.path);
  window.addEventListener('quarantine-updated', refreshQuarantineCount);
  window.addEventListener('keydown', onGlobalShortcut);
});

onUnmounted(() => {
  window.removeEventListener('quarantine-updated', refreshQuarantineCount);
  window.removeEventListener('keydown', onGlobalShortcut);
  clearTimeout(quickToastTimer);
});

watch(() => route.fullPath, () => { refreshQuarantineCount(); rememberRoute(route.path); });
watch(() => route.meta?.title, (title) => { document.title = `${t(title || 'FinançasApp')} · ${t('Finanças Pessoais')}`; }, { immediate: true });
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-app lg:flex-row">
    <a href="#conteudo" class="skip-link">{{ t('Saltar para o conteúdo') }}</a>

    <!-- Cabeçalho compacto em ecrãs pequenos -->
    <header class="z-30 flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-4 lg:hidden">
      <span class="text-base font-bold text-ink">{{ t(pageTitle) }}</span>

      <div class="flex items-center">
      <LanguageSwitcher />
      <ShortcutHelp />
      <RouterLink
        to="/planeamento"
        :aria-label="t('Planeamento')"
        class="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2"
      >
        <CalendarClock class="h-5 w-5" aria-hidden="true" />
      </RouterLink>
      <RouterLink
        to="/manutencao"
        :aria-label="t('Centro de Manutenção')"
        class="relative flex min-h-11 min-w-11 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2"
      >
        <Settings class="h-5 w-5" aria-hidden="true" />
        <span
          v-if="quarantineCount > 0"
          class="absolute right-1.5 top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning-solid px-1 text-xs font-bold text-warning-solid-ink"
          :aria-label="t('{0} movimentos em quarentena', [quarantineCount])"
        >
          {{ quarantineCount }}
        </span>
      </RouterLink>
      </div>
    </header>

    <!-- Sidebar em ecrãs grandes -->
    <AppSidebar :quarantine-count="quarantineCount" />

    <!-- Conteúdo principal -->
    <main id="conteudo" tabindex="-1" class="min-w-0 flex-1 overflow-y-auto p-4 pb-24 sm:p-6 lg:p-8 lg:pb-8">
      <div class="mx-auto max-w-7xl">
        <div
          v-if="quickToast"
          role="status"
          class="mb-4 rounded-xl border border-positive-line bg-positive-soft px-4 py-2.5 text-sm font-medium text-positive-strong shadow-sm"
        >
          {{ quickToast }}
        </div>
        <p class="sr-only" role="status" aria-live="polite">{{ t(pageTitle) }}</p>
        <div class="mb-4 hidden flex-wrap items-center justify-between gap-3 lg:flex">
          <nav v-if="recentRoutes.length" :aria-label="t('Secções recentes')" class="flex flex-wrap items-center gap-2 text-sm">
            <span class="font-semibold text-muted">{{ t('Recentes') }}:</span>
            <RouterLink v-for="item in recentRoutes" :key="item.to" :to="item.to" class="inline-flex min-h-11 items-center rounded-full border border-line-strong bg-surface px-3 font-medium text-ink hover:bg-surface-2">{{ t(item.label) }}</RouterLink>
          </nav>
          <span v-else></span>
          <ShortcutHelp />
        </div>
        <slot />
      </div>
    </main>

    <!-- Barra inferior em ecrãs pequenos -->
    <MobileBottomNav @quick-add="openQuickAdd" />

    <!-- Modal rápido do botão '+' -->
    <TransactionFormModal
      :open="showQuickAddModal"
      :transaction="null"
      :accounts="quickAccounts"
      :categories="quickCategories"
      :people="quickPeople"
      :tags="quickTags"
      @close="showQuickAddModal = false"
      @save="handleSaveQuickTransaction"
    />
  </div>
</template>
