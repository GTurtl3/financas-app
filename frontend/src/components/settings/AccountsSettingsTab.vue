<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
import { reactive, ref } from 'vue';
import { Pencil, Trash2 } from 'lucide-vue-next';
import { accountService } from '../../services/accountService.js';
import { centsToEuroInput, formatCents, maskSensitiveText, parseEurosToCents } from '../../utils/formatters.js';
import { useActionBusy } from '../../composables/useActionBusy.js';
import { useListControls } from '../../composables/useListControls.js';
import ListControls from '../layout/ListControls.vue';
import BalanceReconcilePanel from '../maintenance/BalanceReconcilePanel.vue';
import { confirmDanger } from '../../services/confirmDialog.js';

// Props & Emits
const props = defineProps({
  accounts: { type: Array, default: () => [] }
});
const emit = defineEmits(['refresh', 'error', 'success']);

// Variables
const editingId = ref(null);
const form = reactive({
  name: '',
  type: 'BANK',
  parser_type: 'MANUAL',
  initialBalanceEuros: centsToEuroInput(0),
  currency: 'EUR',
  is_active: true
});

const { isBusy, run: runBusy } = useActionBusy();
const accountTypeLabel = (v) => ({ BANK: t('Banco'), REVOLUT: 'Revolut', CASH: t('Dinheiro'), CARD: t('Cartão'), OTHER: t('Outro') }[v] || v);
const parserLabel = (v) => ({ SANTANDER: 'Santander', REVOLUT: 'Revolut', MANUAL: t('Manual'), GENERIC: t('Qualquer banco') }[v] || v);
const accountSortOptions = [
  { value: 'name', label: 'Nome', get: (a) => a.name },
  { value: 'balance', label: 'Saldo atual', get: (a) => a.current_balance },
  { value: 'type', label: 'Tipo', get: (a) => a.type }
];
const { query: accQuery, sortValue: accSort, sortDir: accSortDir, page: accPage, visibleRows: visibleAccounts, totalFiltered: accTotal, totalPages: accPages, toggleSortDir: toggleAccSortDir } =
  useListControls(() => props.accounts, { searchText: (a) => `${a.name} ${a.type} ${a.parser_type}`, sortOptions: accountSortOptions, pageSize: 20 });

// Helper Methods
function resetForm() {
  editingId.value = null;
  form.name = '';
  form.type = 'BANK';
  form.parser_type = 'MANUAL';
  form.initialBalanceEuros = centsToEuroInput(0);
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
  form.is_active = account.is_active !== 0;
}

// Main Logic
async function handleSubmit() {
  const initialCents = parseEurosToCents(form.initialBalanceEuros);
  if (initialCents === null) {
    emit('error', t('Saldo inicial inválido.'));
    return;
  }

  await runBusy('account-save', async () => {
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
  });
}

async function handleDelete(account) {
  if (!await confirmDanger(t('Eliminar a conta "{0}"?', [account.name]))) return;
  await runBusy(`account-delete:${account.id}`, async () => {
    try {
      await accountService.remove(account.id);
      if (editingId.value === account.id) resetForm();
      emit('refresh');
    } catch (error) {
      emit('error', error.message);
    }
  });
}
</script>

<template>
  <div class="space-y-5">
    <BalanceReconcilePanel :accounts="accounts" @refresh="emit('refresh')" @error="emit('error', $event)" @success="emit('success', $event)" />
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
          <option value="CARD">{{ t('Cartão') }}</option>
          <option value="OTHER">{{ t('Outro') }}</option>
        </select>
      </div>
      <div>
        <label for="accountssettingstab-field-3" class="block text-xs font-medium text-ink-2 mb-1">{{ t('Parser') }}</label>
        <select id="accountssettingstab-field-3" v-model="form.parser_type" class="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm">
          <option value="SANTANDER">Santander</option>
          <option value="REVOLUT">Revolut</option>
          <option value="MANUAL">{{ t('Manual') }}</option>
          <option value="GENERIC">{{ t('Qualquer banco') }}</option>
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
        <button type="submit" :disabled="isBusy('account-save')" class="flex-1 min-h-11 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-ink hover:bg-primary-hover">
          {{ isBusy('account-save') ? t('A guardar…') : editingId ? t('Atualizar') : t('Adicionar') }}
        </button>
        <button v-if="editingId" type="button" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink-2" @click="resetForm">
{{ t('Cancelar') }} </button>
      </div>
    </form>
    <ListControls
      v-if="accounts.length"
      v-model:query="accQuery" v-model:sort-value="accSort" v-model:page="accPage"
      :sort-dir="accSortDir" :sort-options="accountSortOptions" :total="accTotal" :total-pages="accPages"
      :search-label="t('Pesquisar contas')" @toggle-sort-dir="toggleAccSortDir"
    />
    <div class="divide-y divide-line border border-line rounded-xl overflow-hidden">
      <div v-for="acc in visibleAccounts" :key="acc.id" class="px-4 py-3 bg-surface flex items-center justify-between gap-4 text-sm">
        <div>
          <p class="font-semibold text-ink">
            {{ maskSensitiveText(acc.name) }}
            <span v-if="!acc.is_active" class="ml-2 text-xs text-muted">{{ t('(Inativa)') }}</span>
          </p>
          <p class="text-xs text-muted">
{{ t('Tipo:') }} {{ accountTypeLabel(acc.type) }} {{ t('· Parser:') }} {{ parserLabel(acc.parser_type) }} {{ t('· Moeda:') }} {{ acc.currency || 'EUR' }} {{ t('· Saldo inicial:') }} <span class="privacy-sensitive tabular-nums">{{ formatCents(acc.initial_balance) }}</span>
          </p>
        </div>

        <div class="flex items-center gap-3">
          <span class="privacy-sensitive tabular-nums font-bold text-ink">{{ formatCents(acc.current_balance) }}</span>
          <button type="button" :aria-label="t('Editar conta {0}', [maskSensitiveText(acc.name)])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-ink-2" @click="startEdit(acc)">
            <Pencil class="w-4 h-4" />
          </button>
          <button type="button" :disabled="isBusy(`account-delete:${acc.id}`)" :aria-label="t('Eliminar conta {0}', [maskSensitiveText(acc.name)])" class="min-w-11 min-h-11 flex items-center justify-center text-muted hover:text-negative" @click="handleDelete(acc)">
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>