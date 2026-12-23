<script setup>
// Dividir movimento com pessoas em UiModal (Ui* do design system).
import { computed, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { centsToEuroInput, formatCents, parseEurosToCents } from '../../utils/formatters.js';
import UiAlert from '../ui/UiAlert.vue';
import UiButton from '../ui/UiButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  submitError: { type: String, default: '' },
  transaction: { type: Object, default: null },
  people: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'save']);
function requestClose() {
  if (!props.busy) emit('close');
}
const description = computed(() => props.transaction
  ? `${props.transaction.description} ${t('· Total:')} ${formatCents(Math.abs(props.transaction.amount))}`
  : '');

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
  <UiModal :open="open && Boolean(transaction)" :busy="busy"
    :title="t('Dividir Movimento com Pessoas')" :description="description" @close="requestClose">
    <UiAlert v-if="people.length === 0" variant="warning" class="rounded-lg p-3 text-xs">
      {{ t('Ainda não tens pessoas registadas. Cria primeiro uma pessoa na página "Pessoas & Dívidas".') }}
    </UiAlert>

    <UiAlert v-if="errorMessage || submitError" variant="error" class="mb-4 rounded-lg p-3 text-xs">
      {{ errorMessage || submitError }}
    </UiAlert>

    <form v-if="people.length > 0" @submit.prevent="handleSubmit">
      <fieldset :disabled="busy" class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <UiButton variant="ghost" class="px-2 py-1 text-xs font-medium text-accent hover:bg-transparent hover:underline"
            @click="divideEquallyIncludingMe">
            {{ t('Dividir em partes iguais (incluindo a minha parte)') }}
          </UiButton>
          <UiButton variant="ghost" class="px-2 py-1 text-xs font-medium text-positive hover:bg-transparent hover:underline"
            @click="addSplitRow">
            {{ t('+ Adicionar pessoa') }}
          </UiButton>
        </div>

        <div v-for="(row, idx) in splits" :key="idx" class="grid grid-cols-12 gap-2 items-center">
          <UiSelect v-model="row.person_id" required class="col-span-5" :aria-label="t('Pessoa')"
            input-class="px-2.5">
            <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
          </UiSelect>
          <UiInput v-model="row.amountEuros" required inputmode="decimal" class="col-span-3"
            :aria-label="t('Valor (€)')" :placeholder="t('Valor (€)')" input-class="px-2.5" />
          <UiInput v-model="row.description" class="col-span-3"
            :aria-label="t('Nota (opcional)')" :placeholder="t('Nota (opcional)')" input-class="px-2.5" />
          <UiButton v-if="splits.length > 1" variant="icon" class="col-span-1 text-negative hover:bg-negative-soft"
            :aria-label="t('Remover linha {0}', [idx + 1])" @click="removeSplitRow(idx)">✕</UiButton>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <UiButton :disabled="busy" @click="requestClose">{{ t('Cancelar') }}</UiButton>
          <UiButton type="submit" class="bg-accent font-medium text-accent-ink hover:bg-accent-hover"
            :disabled="busy" :loading="busy">
            {{ busy ? t('A guardar...') : t('Guardar Divisão') }}
          </UiButton>
        </div>
      </fieldset>
    </form>
  </UiModal>
</template>
