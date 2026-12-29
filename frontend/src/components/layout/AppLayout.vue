<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { Plus, Lock } from 'lucide-vue-next';
import { authService } from '../../services/authService.js';
import AppSidebar from './AppSidebar.vue';
import LanguageSwitcher from './LanguageSwitcher.vue';
import MobileBottomNav from './MobileBottomNav.vue';
import ShortcutHelp from './ShortcutHelp.vue';
import AccessibilityPanel from './AccessibilityPanel.vue';
import PrivacyToggle from './PrivacyToggle.vue';
import { navItems } from './navItems.js';
import TransactionFormModal from '../transactions/TransactionFormModal.vue';
import { importService } from '../../services/importService.js';
import { accountService } from '../../services/accountService.js';
import { categoryService } from '../../services/categoryService.js';
import { transactionService } from '../../services/transactionService.js';
import { personService } from '../../services/personService.js';
import { tagService } from '../../services/tagService.js';
import { useModalSubmission } from '../../composables/useModalSubmission.js';
import { locale } from '../../i18n/index.js';

// Variables
const route = useRoute();
const router = useRouter();
const organizeCount = ref(0);
const mainEl = ref(null);
const organizeBreakdown = ref(null);
const showQuickAddModal = ref(false);
const quickAccounts = ref([]);
const quickCategories = ref([]);
const quickPeople = ref([]);
const quickTags = ref([]);
const quickToast = ref('');
const quickError = ref('');
const pinSet = ref(false);
const locking = ref(false);
const showCompactTitle = ref(false);
const { busy: quickBusy, error: quickSubmitError, run: runQuickSubmit, reset: resetQuickSubmit } = useModalSubmission();
let quickToastTimer = null;
let organizeRefreshInFlight = null;
let organizeRefreshPending = false;

const pageTitle = computed(() => route.meta?.title || t('FinançasApp'));

// Helper Methods
function refreshOrganizeCount() {
  if (organizeRefreshInFlight) {
    // Não devolver só a promise antiga: agenda um refresh a seguir para
    // o badge refletir o estado depois da última alteração.
    organizeRefreshPending = true;
    return organizeRefreshInFlight;
  }
  organizeRefreshInFlight = (async () => {
    try {
      const res = await importService.getQuarantineCount();
      organizeCount.value = res.organize_pending ?? res.pending ?? 0;
      organizeBreakdown.value = res;
    } catch {
      // Manter último valor conhecido; não apagar badge por falha temporária.
    } finally {
      organizeRefreshInFlight = null;
      if (organizeRefreshPending) {
        organizeRefreshPending = false;
        refreshOrganizeCount();
      }
    }
  })();
  return organizeRefreshInFlight;
}

async function openQuickAdd() {
  if (showQuickAddModal.value || quickBusy.value) return;
  quickError.value = '';
  resetQuickSubmit();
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
  } catch (error) {
    showQuickAddModal.value = false;
    quickError.value = error?.message || t('Não foi possível abrir o novo movimento.');
  }
}

async function handleSaveQuickTransaction({ payload }) {
  const ok = await runQuickSubmit(async () => {
    await transactionService.create(payload);
  });
  if (!ok) return; // erro fica dentro do modal; sem duplicar em retry
  showQuickAddModal.value = false;
  window.dispatchEvent(new Event('transactions-updated'));
  quickToast.value = t('Movimento registado com sucesso.');
  clearTimeout(quickToastTimer);
  quickToastTimer = setTimeout(() => { quickToast.value = ''; }, 3500);
}

function isTypingTarget(target) {
  return target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable);
}
function onGlobalShortcut(event) {
  if (isTypingTarget(event.target)) return;
  // Com um modal aberto, atalhos globais não disparam por trás dele.
  if (showQuickAddModal.value || document.querySelector('[aria-modal="true"]')) return;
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

// Título compacto só depois de o h1 sair de vista: sem duplicar no topo.
function onMainScroll() {
  showCompactTitle.value = (mainEl.value?.scrollTop ?? 0) > 168;
}

async function lockNow() {
  // Estado fresco: PIN pode ter sido definido nesta sessão (Sistema).
  try { pinSet.value = Boolean((await authService.status()).pin_set); } catch { /* mantém último */ }
  if (!pinSet.value) { router.push('/manutencao'); return; }
  if (locking.value) return;
  locking.value = true;
  try {
    await authService.lock();
    window.dispatchEvent(new Event('financas:session-locked'));
  } catch (error) {
    quickError.value = error?.message || t('Não foi possível bloquear.');
  } finally { locking.value = false; }
}

// Lifecycle
onMounted(() => {
  authService.status().then((s) => { pinSet.value = Boolean(s.pin_set); }).catch(() => {});
  refreshOrganizeCount();
  window.addEventListener('quarantine-updated', refreshOrganizeCount);
  window.addEventListener('organize-updated', refreshOrganizeCount);
  window.addEventListener('keydown', onGlobalShortcut);
});

onUnmounted(() => {
  window.removeEventListener('quarantine-updated', refreshOrganizeCount);
  window.removeEventListener('organize-updated', refreshOrganizeCount);
  window.removeEventListener('keydown', onGlobalShortcut);
  clearTimeout(quickToastTimer);
});

watch(() => route.fullPath, () => { refreshOrganizeCount(); authService.status().then((s) => { pinSet.value = Boolean(s.pin_set); }).catch(() => {}); });
// Nova área começa no topo e com foco no conteúdo (teclado/leitor de ecrã).
watch(() => route.path, () => {
  showCompactTitle.value = false;
  if (mainEl.value) { mainEl.value.scrollTop = 0; mainEl.value.focus({ preventScroll: true }); }
});
watch([() => route.meta?.title, locale], ([title]) => { document.title = `${t(title || 'FinançasApp')} · ${t('Finanças Pessoais')}`; }, { immediate: true });
</script>

<template>
  <div class="flex h-dvh flex-col overflow-hidden bg-app lg:flex-row">
    <a href="#conteudo" class="skip-link">{{ t('Saltar para o conteúdo') }}</a>

    <!-- Cabeçalho compacto em ecrãs pequenos -->
    <header class="z-30 flex h-14 min-w-0 shrink-0 items-center justify-between gap-1 overflow-hidden border-b border-line bg-surface px-2 sm:px-4 lg:hidden">
      <RouterLink to="/" class="flex min-h-11 min-w-0 flex-1 items-center truncate text-base font-bold text-ink" :title="t(pageTitle)" :aria-label="t('Início')"><span class="truncate">{{ t(pageTitle) }}</span></RouterLink>

      <div class="flex shrink-0 items-center">
      <LanguageSwitcher compact />
      <PrivacyToggle />
      <ShortcutHelp />
      <button type="button" class="flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-ink hover:bg-surface-2" :disabled="locking" :title="pinSet ? t('Bloquear agora') : t('Define um PIN em Sistema para bloquear')" @click="lockNow">
        <Lock class="h-5 w-5" aria-hidden="true" /><span class="hidden sm:inline">{{ t('Bloquear') }}</span>
      </button>
      <button
        type="button"
        :aria-label="t('Novo movimento rápido')"
        class="flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-primary text-primary-ink"
        @click="openQuickAdd"
      >
        <Plus class="h-5 w-5" aria-hidden="true" />
      </button>
      </div>
    </header>

    <!-- Sidebar em ecrãs grandes -->
    <AppSidebar :organize-count="organizeCount" :organize-breakdown="organizeBreakdown" @quick-add="openQuickAdd" />

    <!-- Conteúdo principal -->
    <main id="conteudo" tabindex="-1" ref="mainEl" class="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 pb-[calc(9rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(9rem+env(safe-area-inset-bottom))] lg:p-8 lg:pb-24 2xl:px-12" @scroll.passive="onMainScroll">
      <div class="app-shell-width mx-auto w-full max-w-[120rem]">
        <div
          v-if="quickToast"
          role="status"
          class="mb-4 rounded-xl border border-positive-line bg-positive-soft px-4 py-2.5 text-sm font-medium text-positive-strong shadow-xs"
        >
          {{ quickToast }}
        </div>
        <div
          v-if="quickError"
          role="alert"
          class="mb-4 rounded-xl border border-negative-line bg-negative-soft px-4 py-2.5 text-sm font-medium text-negative shadow-xs"
        >
          {{ quickError }}
        </div>
        <p class="sr-only" role="status" aria-live="polite">{{ t(pageTitle) }}</p>
        <!-- Sem faixa: contentor transparente e sem cliques; só os botões
             sólidos flutuam sobre o conteúdo que passa por baixo. -->
        <div class="pointer-events-none sticky top-0 z-40 -mx-2 mb-3 hidden items-center justify-between gap-2 bg-app/95 px-2 py-2 backdrop-blur lg:flex">
          <!-- Título da página sempre visível ao fazer scroll, como chip
               compacto na mesma linha das ações (altura já reservada). -->
          <span
            aria-hidden="true"
            class="flex min-h-11 max-w-[50%] items-center truncate rounded-lg border border-line-strong bg-surface px-3 text-sm font-bold text-ink shadow-sm transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none"
            :class="showCompactTitle ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'"
          >{{ t(pageTitle) }}</span>
          <div class="flex items-center gap-2">
            <div class="pointer-events-auto rounded-lg border border-line-strong bg-surface text-ink shadow-sm">
              <PrivacyToggle />
            </div>
            <button type="button" class="pointer-events-auto flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm font-medium text-ink shadow-sm hover:bg-surface-2" :disabled="locking" :title="pinSet ? t('Bloquear agora') : t('Define um PIN em Sistema para bloquear')" @click="lockNow">
              <Lock class="h-4 w-4" aria-hidden="true" />{{ t('Bloquear') }}
            </button>
            <div class="pointer-events-auto rounded-lg border border-line-strong bg-surface text-ink shadow-sm">
              <ShortcutHelp />
            </div>
          </div>
        </div>
        <slot />
      </div>
    </main>

    <AccessibilityPanel />
    <!-- Barra inferior em ecrãs pequenos -->
    <MobileBottomNav :organize-count="organizeCount" :organize-breakdown="organizeBreakdown" />

    <!-- Modal rápido do botão '+' -->
    <TransactionFormModal
      :open="showQuickAddModal"
      :transaction="null"
      :accounts="quickAccounts"
      :categories="quickCategories"
      :people="quickPeople"
      :tags="quickTags"
      :busy="quickBusy"
      :submit-error="quickSubmitError"
      @close="showQuickAddModal = false"
      @save="handleSaveQuickTransaction"
    />
  </div>
</template>
