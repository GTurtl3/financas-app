<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { useModalFocus } from '../../composables/useModalFocus.js';
import { ref, watch } from 'vue';
import { centsToEuroInput, formatCents, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  transaction: { type: Object, default: null },
  people: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);
const { dialogRef, titleId } = useModalFocus(() => props.open && Boolean(props.transaction), () => { if (!props.busy) emit('close'); });

// Variables
const errorMessage = ref('');
const splits = ref([]);

// Helper Methods
function resetSplits() {
  errorMessage.value = '';
  splits.value = [
    {
      person_id: props.people[0]?.id || '',
      amountEuros: props.transaction ? centsToEuroInput(Math.round(Math.abs(props.transaction.amount) / 2)) : '',
      description: ''
    }
  ];
}

function addSplitRow() {
  splits.value.push({ person_id: props.people[0]?.id || '', amountEuros: '', description: '' });
}

function removeSplitRow(index) {
  splits.value.splice(index, 1);
}

function divideEquallyIncludingMe() {
  if (!props.transaction || splits.value.length === 0) return;
  const totalAbs = Math.abs(props.transaction.amount);
  const shareCents = Math.round(totalAbs / (splits.value.length + 1));
  splits.value.forEach((row) => {
    row.amountEuros = centsToEuroInput(shareCents);
  });
}

// Main Logic
function handleSubmit() {
  if (props.busy) return;
  errorMessage.value = '';
  if (!props.transaction) return;

  const parsedSplits = [];
  let sumCents = 0;

  for (const row of splits.value) {
    const cents = parseEurosToCents(row.amountEuros);
    if (!row.person_id || !cents || cents <= 0) {
      errorMessage.value = t('Seleciona a pessoa e indica um valor positivo em cada linha.');
      return;
    }
    sumCents += cents;
    parsedSplits.push({
      person_id: Number(row.person_id),
      amount: cents,
      description: row.description.trim() || undefined
    });
  }

  if (sumCents > Math.abs(props.transaction.amount)) {
    errorMessage.value = t('A soma das divisões não pode ultrapassar o valor da transação.');
    return;
  }

  emit('save', {
    transaction_id: props.transaction.id,
    splits: parsedSplits
  });
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) resetSplits();
});
</script>

<template>
  <div v-if="open && transaction" class="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4" ref="dialogRef" tabindex="-1" role="dialog" aria-modal="true" :aria-busy="busy" :aria-labelledby="titleId">
    <div class="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl max-h-[90dvh] overflow-y-auto space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-lg font-bold text-ink" :id="titleId">{{ t('Dividir Movimento com Pessoas') }}</h2>
          <p class="text-xs text-muted mt-0.5">
            {{ transaction.description }} {{ t('· Total:') }} <strong>{{ formatCents(Math.abs(transaction.amount)) }}</strong>
          </p>
        </div>
        <button type="button" class="btn-icon -mr-2 -mt-2 text-lg leading-none" :aria-label="t('Fechar')" :disabled="busy" @click="emit('close')">✕</button>
      </div>

      <div v-if="people.length === 0" class="rounded-lg bg-warning-soft border border-warning-line p-3 text-xs text-warning-ink">
{{ t('Ainda não tens pessoas registadas. Cria primeiro uma pessoa na página "Pessoas & Dívidas".') }} </div>

      <div v-if="errorMessage || submitError" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-xs text-negative" role="alert">
        {{ errorMessage || submitError }}
      </div>

      <form v-if="people.length > 0" @submit.prevent="handleSubmit">
        <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="flex items-center justify-between">
          <button
            type="button"
            class="text-xs font-medium text-accent hover:underline"
            @click="divideEquallyIncludingMe"
          >
{{ t('Dividir em partes iguais (incluindo a minha parte)') }} </button>
          <button type="button" class="text-xs font-medium text-positive hover:underline" @click="addSplitRow">
{{ t('+ Adicionar pessoa') }} </button>
        </div>

        <div v-for="(row, idx) in splits" :key="idx" class="grid grid-cols-12 gap-2 items-center">
          <select v-model="row.person_id" required class="col-span-5 rounded-lg border border-line-strong px-2.5 py-2 text-sm bg-surface">
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>

          <input
            v-model="row.amountEuros"
            type="text"
            required
            :placeholder="t('Valor (€)')"
            class="col-span-3 rounded-lg border border-line-strong px-2.5 py-2 text-sm"
          />

          <input
            v-model="row.description"
            type="text"
            :placeholder="t('Nota (opcional)')"
            class="col-span-3 rounded-lg border border-line-strong px-2.5 py-2 text-sm"
          />

          <button
            v-if="splits.length > 1"
            type="button"
            class="col-span-1 text-negative hover:text-negative text-sm"
            @click="removeSplitRow(idx)"
          >
            ✕
          </button>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="rounded-lg border border-line-strong px-4 py-2 text-sm text-ink-2" :disabled="busy" @click="emit('close')">
{{ t('Cancelar') }} </button>
          <button type="submit" class="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover" :disabled="busy">
{{ busy ? t('A guardar...') : t('Guardar Divisão') }} </button>
        </div>
        </fieldset>
      </form>
    </div>
  </div>
</template>