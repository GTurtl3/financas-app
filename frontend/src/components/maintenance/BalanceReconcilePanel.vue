<script setup>
// Confirmar Saldo com o Banco: cria checkpoint manual e mostra a
// divergência do intervalo devolvida pela API (cêntimos). Usado em
// Contas e em Organizar; só componentes Ui*.
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { accountService } from '../../services/accountService.js';
import { centsToEuroInput, formatCents, formatSignedCents, parseEurosToCents } from '../../utils/formatters.js';
import { localTodayISO } from '../../utils/localDate.js';
import UiBadge from '../ui/UiBadge.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiEmptyState from '../ui/UiEmptyState.vue';
import UiErrorState from '../ui/UiErrorState.vue';
import UiInput from '../ui/UiInput.vue';
import UiSelect from '../ui/UiSelect.vue';

const { t } = useI18n();
const props = defineProps({ accounts: { type: Array, default: () => [] } });
const emit = defineEmits(['refresh', 'error', 'success']);

const accountId = ref('');
const balanceInput = ref('');
const checkpointDate = ref(localTodayISO());
const checkpoints = ref([]);
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const status = ref('');

const account = computed(() => props.accounts.find((a) => String(a.id) === String(accountId.value)) || null);
const accountOptions = computed(() => props.accounts.map((a) => ({ value: String(a.id), label: a.name })));
const latest = computed(() => checkpoints.value.at(-1) || null);

async function loadCheckpoints() {
  if (!accountId.value) { checkpoints.value = []; return; }
  loading.value = true;
  errorMessage.value = '';
  try {
    checkpoints.value = await accountService.listCheckpoints(accountId.value);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

watch(account, (next) => {
  if (next) balanceInput.value = centsToEuroInput(next.current_balance ?? 0);
  loadCheckpoints();
});
watch(() => props.accounts, (list) => {
  if (!accountId.value && list.length) accountId.value = String(list[0].id);
}, { immediate: true });
onMounted(loadCheckpoints);

async function confirmBalance() {
  if (!account.value || saving.value) return;
  const cents = parseEurosToCents(balanceInput.value);
  if (cents === null) { errorMessage.value = t('Saldo do banco inválido.'); return; }
  if (!checkpointDate.value) { errorMessage.value = t('Escolhe a data do saldo.'); return; }
  saving.value = true;
  errorMessage.value = '';
  try {
    const created = await accountService.createCheckpoint(account.value.id, {
      balance_cents: cents, checkpoint_date: checkpointDate.value
    });
    await loadCheckpoints();
    status.value = created.is_reconciled
      ? t('Saldo confirmado: confere com os movimentos ({0}).', [formatCents(created.balance_cents)])
      : t('Saldo registado com divergência de {0} neste intervalo. Revê movimentos em falta ou duplicados.', [formatSignedCents(created.divergence_cents)]);
    emit('success', status.value);
    emit('refresh');
  } catch (error) {
    errorMessage.value = error.message;
    emit('error', error.message);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UiCard aria-labelledby="balance-reconcile-title">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 id="balance-reconcile-title" class="text-base font-bold text-ink">{{ t('Confirmar Saldo com o Banco') }}</h3>
        <p class="mt-1 text-sm text-muted">{{ t('Compara o saldo que o banco mostra com os movimentos registados. A divergência é por intervalo entre confirmações.') }}</p>
      </div>
      <UiBadge v-if="latest" :variant="latest.is_reconciled ? 'positive' : 'warning'">
        {{ latest.is_reconciled ? t('Reconciliado') : t('Divergência {0}', [formatSignedCents(latest.divergence_cents)]) }}
      </UiBadge>
    </div>

    <UiEmptyState v-if="!accounts.length" class="mt-4" :title="t('Sem contas para reconciliar.')" />
    <div v-else class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <UiSelect v-model="accountId" :label="t('Conta')" :options="accountOptions" />
      <UiInput v-model="balanceInput" :label="t('Saldo no banco (€)')" :hint="account ? t('Saldo calculado na app: {0}', [formatCents(account.current_balance)]) : ''" />
      <UiInput v-model="checkpointDate" type="date" :label="t('Data do saldo')" />
      <div class="flex items-end">
        <UiButton variant="primary" class="w-full" :loading="saving" :disabled="!account" @click="confirmBalance">
          {{ t('Confirmar saldo') }}
        </UiButton>
      </div>
    </div>

    <UiErrorState v-if="errorMessage" class="mt-3" :message="errorMessage" :retry-label="t('Tentar outra vez')" @retry="loadCheckpoints" />
    <p v-if="status" class="mt-3 text-sm font-medium text-ink" role="status" aria-live="polite">{{ status }}</p>

    <div v-if="account && !loading" class="mt-4 text-sm text-muted">
      <p v-if="latest">
        {{ t('Última confirmação: {0} em {1} · esperado {2} · divergência {3}.', [
          formatCents(latest.balance_cents), latest.checkpoint_date || t('sem data'),
          formatCents(latest.expected_balance_cents), formatSignedCents(latest.divergence_cents)
        ]) }}
      </p>
      <p v-else>{{ t('Ainda sem confirmações de saldo nesta conta.') }}</p>
      <ul v-if="checkpoints.length > 1" class="mt-2 space-y-1">
        <li v-for="cp in [...checkpoints].reverse().slice(0, 5)" :key="cp.id" class="flex flex-wrap gap-x-3">
          <span>{{ cp.checkpoint_date || t('sem data') }}</span>
          <strong class="text-ink">{{ formatCents(cp.balance_cents) }}</strong>
          <span>{{ t('divergência {0}', [formatSignedCents(cp.divergence_cents)]) }}</span>
          <UiBadge :variant="cp.is_reconciled ? 'positive' : 'warning'">{{ cp.is_reconciled ? t('Reconciliado') : t('Por rever') }}</UiBadge>
        </li>
      </ul>
    </div>
  </UiCard>
</template>
