<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
import { localTodayISO } from '../../utils/localDate.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { reactive, ref, watch } from 'vue';
import { centsToEuroInput, getCurrentYearMonth, parseEurosToCents } from '../../utils/formatters.js';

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
const { dialogRef, titleId } = useModalFocus(() => props.open, () => { if (!props.busy) emit('close'); });

// Variables
const errorMessage = ref('');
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
  if (props.transaction) {
    form.account_id = props.transaction.account_id;
    form.category_id = props.transaction.category_id ?? '';
    form.person_id = props.transaction.person_id ?? '';
    form.tag_ids = (props.transaction.tags || []).map((t) => t.id);
    form.date = props.transaction.date;
    form.amountEuros = centsToEuroInput(Math.abs(props.transaction.amount));
    form.direction = props.transaction.amount < 0 ? 'OUT' : 'IN';
    form.description = props.transaction.description;
    form.type = props.transaction.type;
    form.notes = props.transaction.notes || '';
  } else {
    form.account_id = props.accounts[0]?.id || '';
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
}

function handleTypeChange() {
  if (form.type === 'EXPENSE') form.direction = 'OUT';
  if (form.type === 'INCOME' || form.type === 'REFUND') form.direction = 'IN';
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  const cents = parseEurosToCents(form.amountEuros);
  if (!cents || cents <= 0) {
    errorMessage.value = t('Indica um valor positivo em euros (ex.: 12.50).');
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
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl max-h-[90dvh] overflow-y-auto space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-lg font-bold text-ink" :id="titleId">
          {{ transaction ? t('Editar Movimento') : t('Novo Movimento') }}
        </h2>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <form @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="transactionformmodal-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Conta') }}</label>
            <select id="transactionformmodal-field-1" v-model="form.account_id" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
              <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
            </select>
          </div>
          <div>
            <label for="transactionformmodal-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Data') }}</label>
            <input id="transactionformmodal-field-2" v-model="form.date" type="date" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
        </div>

        <div class="grid grid-cols-3 gap-3">
          <div>
            <label for="transactionformmodal-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tipo') }}</label>
            <select id="transactionformmodal-field-3" v-model="form.type" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface" @change="handleTypeChange">
              <option value="EXPENSE">{{ t('Despesa') }}</option>
              <option value="INCOME">{{ t('Entrada') }}</option>
              <option value="TRANSFER">{{ t('Transferência') }}</option>
              <option value="REFUND">{{ t('Reembolso') }}</option>
              <option value="DEBT_SETTLEMENT">{{ t('Acerto Dívida') }}</option>
            </select>
          </div>
          <div>
            <label for="transactionformmodal-field-4" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Sentido') }}</label>
            <select id="transactionformmodal-field-4" v-model="form.direction" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
              <option value="OUT">{{ t('Saída (-)') }}</option>
              <option value="IN">{{ t('Entrada (+)') }}</option>
            </select>
          </div>
          <div>
            <label for="transactionformmodal-field-5" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Valor (€)') }}</label>
            <input id="transactionformmodal-field-5" v-model="form.amountEuros" type="text" required :placeholder="centsToEuroInput(0)" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
          </div>
        </div>

        <div>
          <label for="transactionformmodal-field-6" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Descrição') }}</label>
          <input id="transactionformmodal-field-6" v-model="form.description" type="text" required class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
        </div>

        <div>
          <label for="transactionformmodal-field-7" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Categoria (opcional)') }}</label>
          <select id="transactionformmodal-field-7" v-model="form.category_id" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
            <option value="">{{ t('Sem categoria (aplicar regras automáticas ao criar)') }}</option>
            <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
          </select>
        </div>

        <div v-if="people.length > 0">
          <label for="tx-person" class="block text-xs font-medium text-muted mb-1">{{ t('Perfil (Pessoa / Entidade — opcional)') }}</label>
          <select id="tx-person" v-model="form.person_id" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface">
            <option value="">{{ t('Sem perfil associado') }}</option>
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>

        <div v-if="tags.length > 0">
          <span class="block text-xs font-medium text-muted mb-1.5">{{ t('Tags') }}</span>
          <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('Tags do movimento')">
            <button
              v-for="tag in tags"
              :key="tag.id"
              type="button"
              :aria-pressed="form.tag_ids.includes(tag.id)"
              class="min-h-[44px] px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors"
              :class="form.tag_ids.includes(tag.id)
                ? 'bg-inkbtn text-inkbtn-ink border-inkbtn'
                : 'bg-surface text-ink-2 border-line-strong hover:bg-surface-2'"
              @click="toggleTagId(tag.id)"
            >
              #{{ tag.name }}
            </button>
          </div>
        </div>

        <div>
          <label for="transactionformmodal-field-8" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Notas') }}</label>
          <input id="transactionformmodal-field-8" v-model="form.notes" type="text" class="w-full rounded-lg border border-line-strong px-3 py-2 text-sm" />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2 hover:bg-surface-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
          <button type="submit" class="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Guardar') }} </button>
        </div>
        </fieldset>
      </form>
    </div>
  </div>
</template>