<script setup>
// Descoberta online opt-in só empresas: consentimento por consulta,
// envia só nome normalizado (Wikidata CC0) ou NIPC (VIES).
import { ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { automationService } from '../../services/automationService.js';
import UiModal from '../ui/UiModal.vue';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import { maskSensitiveText } from '../../utils/formatters.js';

const { t } = useI18n();
const props = defineProps({ open: Boolean, categories: { type: Array, default: () => [] } });
const emit = defineEmits(['close', 'success', 'error']);
const consent = ref(false);
const name = ref('');
const nipc = ref('');
const busy = ref(false);
const preview = ref(null);
const categoryId = ref('');

async function search() {
  busy.value = true; preview.value = null;
  try {
    preview.value = await automationService.previewCompanyLookup({
      consent: consent.value, name: name.value || undefined, nipc: nipc.value || undefined
    });
    categoryId.value = preview.value.suggestion?.category_id || '';
  } catch (e) { emit('error', e.message); } finally { busy.value = false; }
}
async function confirm() {
  busy.value = true;
  try {
    const res = await automationService.confirmCompanyLookup({
      keyword: name.value || preview.value.company_name, category_id: categoryId.value
    });
    emit('success', t('Regra criada: {0} → {1}.', [res.keyword, maskSensitiveText(res.category_name)]));
    emit('close');
  } catch (e) { emit('error', e.message); } finally { busy.value = false; }
}
</script>

<template>
  <UiModal :open="props.open" :title="t('Descobrir empresa online')" @close="emit('close')">
    <p class="text-sm text-muted">{{ t('Opt-in, só empresas. Envia apenas o nome normalizado para a Wikidata (dados CC0) ou o NIPC para o VIES da Comissão Europeia. Nunca pessoas, valores, datas ou contas. Resultado fica em cache local.') }}</p>
    <div class="mt-4 space-y-3">
      <UiInput v-model="name" :label="t('Nome da empresa (com LDA/SA/... )')" />
      <UiInput v-model="nipc" :label="t('ou NIPC (9 dígitos)')" inputmode="numeric" />
      <UiCheckbox v-model="consent"><span class="text-sm text-ink">{{ t('Consinto enviar só este nome/NIPC nesta consulta.') }}</span></UiCheckbox>
      <UiButton variant="primary" :disabled="!consent || busy" :loading="busy" @click="search">{{ t('Pesquisar online') }}</UiButton>
    </div>
    <div v-if="preview" class="mt-4 rounded-xl border border-line p-3 text-sm text-ink">
      <p><strong>{{ preview.company_name || t('Sem resultado') }}</strong>
        <span v-if="preview.description" class="text-muted"> · {{ preview.description }}</span></p>
      <p class="mt-1 text-xs text-muted">{{ t('Fonte: {0}', [preview.source]) }}<span v-if="preview.cached"> · {{ t('cache local, nada foi enviado') }}</span></p>
      <p v-if="preview.suggestion" class="mt-2">{{ t('Categoria sugerida: {0} ({1}%)', [maskSensitiveText(preview.suggestion.category_name), preview.suggestion.confidence]) }}</p>
      <UiSelect v-model="categoryId" class="mt-3" :label="t('Categoria a aplicar')"
        :options="categories.map((c) => ({ value: c.id, label: c.name }))" />
      <UiButton class="mt-3" variant="primary" :disabled="!categoryId || busy" :loading="busy" @click="confirm">
        {{ t('Confirmar e criar regra') }}
      </UiButton>
    </div>
  </UiModal>
</template>
