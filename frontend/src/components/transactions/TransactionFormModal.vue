<script setup>
// Formulário de movimento em UiModal (Ui* do design system).
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
import { centsToEuroInput, getCurrentYearMonth, parseEurosToCents } from '../../utils/formatters.js';
import UiAlert from '../ui/UiAlert.vue';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import UiSelect from '../ui/UiSelect.vue';
import { confirmDanger } from '../../services/confirmDialog.js';
const { t, intlLocale } = useI18n();

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  transaction: { type: Object, default: null },
  accounts: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);
let closeConfirming = false;
async function requestClose() {
  if (props.busy || closeConfirming) return;
  // Draft por guardar: Escape/Cancelar/✕ não descartam em silêncio.
  if (isDirty()) {
    closeConfirming = true;
    try {
      if (!await confirmDanger(t('Descartar as alterações por guardar?'))) return;
    } finally { closeConfirming = false; }
  }
  emit('close');
}
const typeOptions = computed(() => [
  { value: 'EXPENSE', label: t('Despesa') },
  { value: 'INCOME', label: t('Entrada') },
  { value: 'TRANSFER', label: t('Transferência') },
  { value: 'REFUND', label: t('Reembolso') },
  { value: 'DEBT_SETTLEMENT', label: t('Acerto Dívida') }
]);
const directionOptions = computed(() => [
  { value: 'OUT', label: t('Saída (-)') },
  { value: 'IN', label: t('Entrada (+)') }
]);
// Despesa/Entrada/Reembolso já dizem o sinal; só Transferência e
// Acerto Dívida precisam de Sentido explícito.
const needsDirection = computed(() => ['TRANSFER', 'DEBT_SETTLEMENT'].includes(form.type));
const profileQuery = ref('');
const filteredPeople = computed(() => {
  const needle = profileQuery.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const matches = needle
    ? props.people.filter((person) => person.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(needle))
    : props.people;
  const selected = props.people.find((person) => String(person.id) === String(form.person_id));
  const visible = matches.slice(0, 50);
  return selected && !visible.some((person) => person.id === selected.id)
    ? [selected, ...visible]
    : visible;
});

// Variables
const errorMessage = ref('');
const fieldErrors = reactive({});
let initialSnapshot = '';
const form = reactive({
  account_id: '',
  category_id: '',
  person_id: '',
  tag_ids: [],
  date: `${getCurrentYearMonth()}-01`,
  amountEuros: '',
  direction: 'OUT',
  description: '',
  type: 'EXPENSE',
  notes: ''
});

// Helper Methods
function toggleTagId(tagId) {
  if (form.tag_ids.includes(tagId)) {
    form.tag_ids = form.tag_ids.filter((id) => id !== tagId);
  } else {
    form.tag_ids = [...form.tag_ids, tagId];
  }
}

function resetForm() {
  errorMessage.value = '';
  profileQuery.value = '';
  if (props.transaction) {
    form.account_id = props.transaction.account_id;
    form.category_id = props.transaction.category_id ?? '';
    form.person_id = props.transaction.person_id ?? '';
    form.tag_ids = (props.transaction.tags || []).map((tag) => tag.id);
    form.date = props.transaction.date;
    form.amountEuros = centsToEuroInput(Math.abs(props.transaction.amount));
    form.direction = props.transaction.amount < 0 ? 'OUT' : 'IN';
    form.description = props.transaction.description;
    form.type = props.transaction.type;
    form.notes = props.transaction.notes || '';
  } else {
    form.account_id = props.accounts.find((a) => a.is_active !== 0 && a.is_active !== false && a.type !== 'CASH')?.id || '';
    form.category_id = '';
    form.person_id = '';
    form.tag_ids = [];
    form.date = localTodayISO();
    form.amountEuros = '';
    form.direction = 'OUT';
    form.description = '';
    form.type = 'EXPENSE';
    form.notes = '';
  }
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key]);
  initialSnapshot = JSON.stringify(form);
}
function isDirty() {
  return initialSnapshot !== '' && JSON.stringify(form) !== initialSnapshot;
}
function handleTypeChange() {
  if (form.type === 'EXPENSE') form.direction = 'OUT';
  if (form.type === 'INCOME' || form.type === 'REFUND') form.direction = 'IN';
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  Object.keys(fieldErrors).forEach((key) => delete fieldErrors[key]);
  const cents = parseEurosToCents(form.amountEuros);
  if (!form.account_id) fieldErrors.account_id = t('Escolhe uma conta.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || Number.isNaN(Date.parse(form.date))) {
    fieldErrors.date = t('Indica uma data válida.');
  }
  if (!cents || cents <= 0) fieldErrors.amountEuros = t('Indica um valor positivo em euros (ex.: 12.50).');
  if (!form.description.trim()) fieldErrors.description = t('Indica uma descrição.');
  if (Object.keys(fieldErrors).length) {
    errorMessage.value = t('Corrige os campos assinalados.');
    nextTick(() => document.querySelector('[aria-invalid="true"]')?.focus({ preventScroll: false }));
    return;
  }

  const signedAmount = form.direction === 'OUT' ? -Math.abs(cents) : Math.abs(cents);
  const payload = {
    account_id: Number(form.account_id),
    category_id: form.category_id ? Number(form.category_id) : null,
    date: form.date,
    amount: signedAmount,
    description: form.description.trim(),
    type: form.type,
    notes: form.notes.trim() || null
  };

  if (props.people.length > 0) {
    payload.person_id = form.person_id ? Number(form.person_id) : null;
  }
  if (props.tags.length > 0) {
    payload.tag_ids = form.tag_ids;
  }

  emit('save', {
    id: props.transaction?.id || null,
    payload
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetForm();
}, { immediate: true });
watch(form, () => {
  for (const key of Object.keys(fieldErrors)) {
    if (key === 'amountEuros' ? parseEurosToCents(form.amountEuros) > 0 : String(form[key] ?? '').trim()) {
      delete fieldErrors[key];
    }
  }
});
</script>

<template>
  <UiModal :open="open" :busy="busy" :title="transaction ? t('Editar Movimento') : t('Novo Movimento')"
    @close="requestClose">
    <UiAlert v-if="errorMessage || submitError" variant="error" :message="errorMessage || submitError" class="mb-4 rounded-lg p-3 text-xs" />

    <form novalidate @submit.prevent="handleSubmit">
      <p class="mb-3 text-xs text-muted">{{ t('Campos com * são obrigatórios.') }}</p>
      <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <UiSelect v-model="form.account_id" required :error="fieldErrors.account_id" :label="t('Conta')" label-class="text-xs">
            <option value="">{{ t('Escolhe uma conta…') }}</option>
            <option v-for="acc in accounts" :key="acc.id" :value="acc.id" :disabled="acc.is_active === 0 || acc.is_active === false">{{ acc.name }}{{ acc.is_active === 0 || acc.is_active === false ? t(' (inativa)') : '' }}</option>
          </UiSelect>
          <UiInput v-model="form.date" type="date" required :lang="intlLocale" :error="fieldErrors.date" :label="t('Data')" label-class="text-xs" />
        </div>

        <div class="grid gap-3" :class="needsDirection ? 'grid-cols-3' : 'grid-cols-2'">
          <UiSelect v-model="form.type" required :label="t('Tipo')" label-class="text-xs"
            :options="typeOptions" @change="handleTypeChange" />
          <UiSelect v-if="needsDirection" v-model="form.direction" required :label="t('Sentido')" label-class="text-xs"
            :options="directionOptions" />
          <UiInput v-model="form.amountEuros" required :error="fieldErrors.amountEuros" inputmode="decimal"
            :label="t('Valor (€)')" label-class="text-xs" :placeholder="centsToEuroInput(0)" />
        </div>

        <UiInput v-model="form.description" required :error="fieldErrors.description" :label="t('Descrição')" label-class="text-xs" />

        <UiSelect v-model="form.category_id" :label="t('Categoria (opcional)')" label-class="text-xs">
          <option value="">{{ t('Sem categoria (aplicar regras automáticas ao criar)') }}</option>
          <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
        </UiSelect>

        <details class="space-y-3" :open="Boolean(form.person_id || form.tag_ids.length || form.notes)">
          <summary class="min-h-11 cursor-pointer py-2 text-sm font-semibold text-ink">{{ t('Mais opções') }}</summary>
        <div v-if="people.length > 0" class="space-y-2">
          <UiInput v-model="profileQuery" type="search" autocomplete="off"
            :label="t('Pesquisar perfil')" label-class="text-xs text-muted"
            :placeholder="t('Escreve para filtrar perfis')" />
          <UiSelect v-model="form.person_id"
            :label="t('Perfil (Pessoa / Entidade — opcional)')" label-class="text-xs text-muted"
            :hint="people.length > filteredPeople.length ? t('A mostrar {0} de {1} perfis. Pesquisa para encontrar outro.', [filteredPeople.length, people.length]) : ''">
            <option value="">{{ t('Sem perfil associado') }}</option>
            <option v-for="p in filteredPeople" :key="p.id" :value="p.id">{{ p.name }}</option>
          </UiSelect>
        </div>

        <div v-if="tags.length > 0">
          <span class="block text-xs font-medium text-muted mb-1.5">{{ t('Tags') }}</span>
          <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('Tags do movimento')">
            <UiButton v-for="tag in tags" :key="tag.id"
              class="rounded-full px-2.5 py-1 text-xs font-semibold transition-colors"
              :class="form.tag_ids.includes(tag.id)
                ? 'border-inkbtn bg-inkbtn text-inkbtn-ink hover:bg-inkbtn'
                : ''"
              :aria-pressed="form.tag_ids.includes(tag.id)" @click="toggleTagId(tag.id)">
              #{{ tag.name }}
            </UiButton>
          </div>
        </div>

        <UiInput v-model="form.notes" :label="t('Notas')" label-class="text-xs" />
        </details>

        <div class="flex justify-end gap-2 pt-2">
          <UiButton :disabled="busy" @click="requestClose">{{ t('Cancelar') }}</UiButton>
          <UiButton type="submit" variant="primary" class="font-medium" :disabled="busy" :loading="busy">
            {{ busy ? t('A guardar...') : t('Guardar') }}
          </UiButton>
        </div>
      </fieldset>
    </form>
  </UiModal>
</template>
