<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { reactive, ref } from 'vue';
import { Pencil, Trash2 } from 'lucide-vue-next';
import { accountService } from '../../services/accountService.js';
import { centsToEuroInput, formatCents, parseEurosToCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error']);

// Variables
const editingId = ref(null);
const form = reactive({
  name: '',
  type: 'BANK',
  parser_type: 'MANUAL',
  initialBalanceEuros: '0.00',
  currency: 'EUR',
  is_active: true
});

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.name = '';
  form.type = 'BANK';
  form.parser_type = 'MANUAL';
  form.initialBalanceEuros = '0.00';
  form.currency = 'EUR';
  form.is_active = true;
}

function startEdit(account) {
  editingId.value = account.id;
  form.name = account.name;
  form.type = account.type;
  form.parser_type = account.parser_type;
  form.initialBalanceEuros = centsToEuroInput(account.initial_balance);
  form.currency = account.currency || 'EUR';
  form.is_active = account.is_active === 1;
}

// Main Logic
async function handleSubmit() {
  const initialCents = parseEurosToCents(form.initialBalanceEuros);
  if (initialCents === null) {
    emit('error', t('Saldo inicial inválido.'));
    return;
  }

  try {
    const payload = {
      name: form.name.trim(),
      type: form.type,
      parser_type: form.parser_type,
      initial_balance: initialCents,
      currency: form.currency.trim().toUpperCase(),
      is_active: form.is_active
    };

    if (editingId.value) {
      await accountService.update(editingId.value, payload);
    } else {
      await accountService.create(payload);
    }
    resetForm();
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}

async function handleDelete(account) {
  if (!window.confirm(t('Eliminar a conta "{0}"?', [account.name]))) return;
  try {
    await accountService.remove(account.id);
    emit('refresh');
  } catch (error) {
    emit('error', error.message);
  }
}
</script>

<template>
  <div class="space-y-5">
    <form class="bg-surface-2 rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="handleSubmit">
      <div class="sm:col-span-2">
        <label for="accountssettingstab-field-1" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Nome da Conta') }}</label>
        <input id="accountssettingstab-field-1" v-model="form.name" type="text" required :placeholder="t('Ex.: Santander')" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
      </div>
      <div>
        <label for="accountssettingstab-field-2" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Tipo') }}</label>
        <select id="accountssettingstab-field-2" v-model="form.type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="BANK">{{ t('Banco') }}</option>
          <option value="REVOLUT">Revolut</option>
          <option value="CASH">{{ t('Dinheiro') }}</option>
          <option value="CARD">{{ t('CARD (cartão)') }}</option>
          <option value="OTHER">{{ t('OTHER (outro)') }}</option>
        </select>
      </div>
      <div>
        <label for="accountssettingstab-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Parser') }}</label>
        <select id="accountssettingstab-field-3" v-model="form.parser_type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="SANTANDER">Santander</option>
          <option value="REVOLUT">Revolut</option>
          <option value="MANUAL">{{ t('Manual') }}</option>
          <option value="GENERIC">{{ t('GENERIC (qualquer banco)') }}</option>
        </select>
      </div>
      <div>
        <label for="accountssettingstab-field-4" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Saldo Inicial (€)') }}</label>
        <input id="accountssettingstab-field-4" v-model="form.initialBalanceEuros" type="text" required class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm" />
      </div>

      <div>
        <label for="accountssettingstab-currency" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Moeda') }}</label>
        <input id="accountssettingstab-currency" v-model="form.currency" type="text" maxlength="3" required class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm uppercase" />
      </div>
      <div class="flex gap-2">
        <button type="submit" class="flex-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ editingId ? t('Atualizar') : t('Adicionar') }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink-2" @click="resetForm">
{{ t('Cancelar') }} </button>
      </div>
    </form>
    <div class="divide-y divide-line border border-line rounded-xl overflow-hidden">
      <div v-for="acc in accounts" :key="acc.id" class="px-4 py-3 bg-surface flex items-center justify-between gap-4 text-sm">
        <div>
          <p class="font-semibold text-ink">
            {{ acc.name }}
            <span v-if="!acc.is_active" class="ml-2 text-xs text-muted">{{ t('(Inativa)') }}</span>
          </p>
          <p class="text-xs text-muted">
{{ t('Tipo:') }} {{ acc.type }} {{ t('· Parser:') }} {{ acc.parser_type }} {{ t('· Moeda:') }} {{ acc.currency || 'EUR' }} {{ t('· Saldo inicial:') }} {{ formatCents(acc.initial_balance) }}
          </p>
        </div>

        <div class="flex items-center gap-3">
          <span class="font-bold text-ink">{{ formatCents(acc.current_balance) }}</span>
          <button type="button" :aria-label="t('Editar conta {0}', [acc.name])" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-ink-2" @click="startEdit(acc)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" :aria-label="t('Eliminar conta {0}', [acc.name])" class="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-negative" @click="handleDelete(acc)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>