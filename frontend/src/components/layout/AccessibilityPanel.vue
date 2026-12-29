<script setup>
// Imports
import { nextTick, onMounted, onUnmounted, reactive, ref, useId } from 'vue';
import { Accessibility, X } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();

// Variables
const open = ref(false);
// Painel não-modal (popover): sem focus trap nem scroll-lock; o foco entra
// ao abrir, Escape fecha e devolve o foco ao botão, e sair com Tab fecha.
const titleId = `accessibility-title-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
const panelRef = ref(null);
const toggleButton = ref(null);
const defaults = { theme: 'auto', accent: 'verde', layout: 'normal', contrast: 'normal', text: '100', density: 'comfortable', motion: 'auto', focus: 'normal' };
const settings = reactive({ ...defaults });

// Helper Methods
function apply() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.accent = settings.accent;
  root.dataset.layout = settings.layout;
  root.dataset.contrast = settings.contrast;
  root.dataset.textSize = settings.text;
  root.dataset.density = settings.density;
  root.dataset.motion = settings.motion;
  root.dataset.focus = settings.focus;
  try { localStorage.setItem('financas-accessibility', JSON.stringify(settings)); } catch { /* opcional */ }
}
function set(key, value) { settings[key] = value; apply(); }
function reset() { Object.assign(settings, defaults); apply(); }
function closePanel({ restoreFocus = true } = {}) {
  if (!open.value) return;
  open.value = false;
  if (restoreFocus) nextTick(() => toggleButton.value?.focus({ preventScroll: true }));
}
async function togglePanel() {
  if (open.value) { closePanel(); return; }
  open.value = true;
  await nextTick();
  panelRef.value?.querySelector('button')?.focus({ preventScroll: true });
}
function onFocusOut(event) {
  if (open.value && !event.currentTarget.contains(event.relatedTarget)) {
    closePanel({ restoreFocus: false });
  }
}
function onKey(event) {
  // Só quando o foco está no painel/botão (não rouba o Escape a um modal).
  if (event.key !== 'Escape' || !open.value) return;
  if (panelRef.value?.contains(document.activeElement) || document.activeElement === toggleButton.value) {
    closePanel();
  }
}

// Lifecycle
onMounted(() => {
  try { Object.assign(settings, defaults, JSON.parse(localStorage.getItem('financas-accessibility') || '{}')); } catch { /* defaults */ }
  apply();
  window.addEventListener('keydown', onKey);
});
onUnmounted(() => window.removeEventListener('keydown', onKey));

const groups = [
  { key: 'theme', label: 'Tema', options: [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']] },
  { key: 'accent', label: 'Cor principal', options: [['verde', 'Verde'], ['azul', 'Azul'], ['roxo', 'Roxo'], ['laranja', 'Laranja'], ['rosa', 'Rosa']] },
  { key: 'layout', label: 'Largura', options: [['estreita', 'Estreita'], ['normal', 'Normal'], ['larga', 'Larga']] },
  { key: 'contrast', label: 'Contraste', options: [['normal', 'Normal'], ['high', 'Alto']] },
  { key: 'text', label: 'Tamanho do texto', options: [['100', '100%'], ['112', '112%'], ['125', '125%']] },
  { key: 'density', label: 'Densidade', options: [['comfortable', 'Confortável'], ['compact', 'Compacta']] },
  { key: 'motion', label: 'Movimento', options: [['auto', 'Automático'], ['reduced', 'Reduzido']] },
  { key: 'focus', label: 'Foco do teclado', options: [['normal', 'Normal'], ['strong', 'Reforçado']] }
];
</script>

<template>
  <div class="pointer-events-none fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 lg:bottom-6" @focusout="onFocusOut">
    <section v-if="open" id="accessibility-panel" ref="panelRef" :aria-labelledby="titleId"
      class="pointer-events-auto mb-3 max-h-[calc(100dvh-10rem-env(safe-area-inset-bottom))] w-[min(22rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain lg:max-h-[calc(100dvh-8rem-env(safe-area-inset-bottom))] rounded-2xl border border-line bg-surface p-4 text-ink shadow-xl">
      <div class="mb-3 flex items-center justify-between gap-3">
        <h2 :id="titleId" class="text-base font-bold">{{ t('Aparência e acessibilidade') }}</h2>
        <button type="button" class="btn-icon" :aria-label="t('Fechar')" @click="closePanel()">
          <X class="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <fieldset v-for="group in groups" :key="group.key" class="mb-4">
        <legend class="mb-2 text-sm font-semibold">{{ t(group.label) }}</legend>
        <div class="flex flex-wrap gap-2" role="group" :aria-label="t(group.label)">
          <button v-for="[value, label] in group.options" :key="value" type="button"
            :aria-pressed="settings[group.key] === value"
            :class="['min-h-11 rounded-lg border px-3 text-sm', settings[group.key] === value
              ? 'border-primary bg-primary font-semibold text-primary-ink'
              : 'border-line-strong bg-surface text-ink hover:bg-surface-2']"
            @click="set(group.key, value)">{{ t(label) }}</button>
        </div>
      </fieldset>
      <button type="button" class="btn-secondary w-full" @click="reset">{{ t('Repor predefinições') }}</button>
    </section>
    <button ref="toggleButton" type="button" class="group pointer-events-auto ml-auto flex h-12 min-w-12 items-center justify-center rounded-full bg-primary px-3 font-semibold text-primary-ink shadow-lg hover:bg-primary-hover"
      :aria-expanded="open" aria-controls="accessibility-panel" :aria-label="t('Abrir opções de acessibilidade')"
      @click="togglePanel">
      <Accessibility class="h-6 w-6" aria-hidden="true" />
      <!-- Nome só em hover (rato) ou foco por teclado; o aria-label cobre o repouso e o toque. -->
      <span class="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:max-w-56 group-hover:pl-2 group-hover:opacity-100 group-focus-visible:max-w-56 group-focus-visible:pl-2 group-focus-visible:opacity-100 motion-reduce:transition-none">{{ t('Acessibilidade') }}</span>
    </button>
  </div>
</template>
