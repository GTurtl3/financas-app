<script setup>
// Limpeza reversível de perfis lixo: preview com motivo, seleção,
// confirmar e desfazer. Movimentos/categorias nunca são apagados.
import { computed, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { personService } from '../../services/personService.js';
import UiButton from '../ui/UiButton.vue';
import UiModal from '../ui/UiModal.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiAlert from '../ui/UiAlert.vue';
import UiLoadingState from '../ui/UiLoadingState.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'cleaned']);

const loading = ref(false);
const busy = ref(false);
const errorMessage = ref('');
const candidates = ref([]);
const selected = ref(new Set());
const lastBatch = ref(null);
const selectable = computed(() => candidates.value.filter((c) => !c.blocked));

async function load() {
  loading.value = true;
  errorMessage.value = '';
  try {
    const res = await personService.cleanupPreview();
    candidates.value = res.candidates || [];
    selected.value = new Set(selectable.value.filter((c) => !c.linked_transactions).map((c) => c.id));
  } catch (error) {
    errorMessage.value = error?.message || t('Não foi possível analisar os perfis.');
  } finally { loading.value = false; }
}

function toggle(id) {
  const next = new Set(selected.value);
  if (next.has(id)) next.delete(id); else next.add(id);
  selected.value = next;
}

async function apply() {
  busy.value = true;
  errorMessage.value = '';
  try {
    const res = await personService.cleanup([...selected.value]);
    lastBatch.value = res.batch_id;
    emit('cleaned', res.removed_count);
    await load();
  } catch (error) {
    errorMessage.value = error?.message || t('Não foi possível limpar os perfis.');
  } finally { busy.value = false; }
}

async function undo() {
  busy.value = true;
  try {
    await personService.cleanupUndo(lastBatch.value);
    lastBatch.value = null;
    emit('cleaned', 0);
    await load();
  } catch (error) {
    errorMessage.value = error?.message || t('Não foi possível desfazer.');
  } finally { busy.value = false; }
}

watch(() => props.open, (open) => { if (open) load(); });
</script>

<template>
  <UiModal :open="open" :title="t('Limpar perfis')" size="2xl" :busy="busy" @close="emit('close')">
    <p class="mb-3 text-sm text-muted">
      {{ t('Canais, rótulos genéricos, códigos e variantes duplicadas. Nada é apagado sem confirmares; movimentos e categorias ficam intactos e podes desfazer.') }}
    </p>
    <UiAlert v-if="errorMessage" variant="error" class="mb-3 p-3 text-sm">{{ errorMessage }}</UiAlert>
    <p v-if="!loading && candidates.length" class="mb-3 text-sm text-muted" role="status">
      {{ t('{0} candidato(s) · {1} pré-selecionado(s) com 0 movimentos · {2} bloqueado(s) por dívidas/acertos. Revê antes de remover.', [candidates.length, selected.size, candidates.filter((c) => c.blocked).length]) }}
    </p>
    <UiLoadingState v-if="loading" :label="t('A carregar...')" />
    <UiEmptyState v-else-if="!candidates.length" :title="t('Sem perfis lixo detetados.')" />
    <ul v-else class="max-h-[50vh] divide-y divide-line overflow-y-auto">
      <li v-for="c in candidates" :key="c.id" class="flex items-center gap-3 py-2.5">
        <UiCheckbox :model-value="selected.has(c.id)" :disabled="c.blocked || busy"
          :aria-label="c.name" @update:model-value="toggle(c.id)" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold text-ink">{{ c.name }}</p>
          <p class="text-xs text-muted">{{ c.blocked ? c.blocked_reason : c.reason }} · {{ t('{0} mov. associado(s)', [c.linked_transactions]) }}</p>
        </div>
      </li>
    </ul>
    <template #footer>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <UiButton v-if="lastBatch" :disabled="busy" @click="undo">{{ t('Desfazer limpeza') }}</UiButton>
        <span v-else />
        <div class="flex gap-2">
          <UiButton :disabled="busy" @click="emit('close')">{{ t('Fechar') }}</UiButton>
          <UiButton variant="primary" :disabled="busy || !selected.size" :loading="busy" @click="apply">
            {{ t('Remover {0} perfil(is)', [selected.size]) }}
          </UiButton>
        </div>
      </div>
    </template>
  </UiModal>
</template>
