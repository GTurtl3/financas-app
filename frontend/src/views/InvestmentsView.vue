<script setup>
import { useI18n } from '../i18n/index.js';
import { localTodayISO } from '../utils/localDate.js';
const { t } = useI18n();
import { onMounted, reactive, ref } from 'vue';
import { investmentService } from '../services/investmentService.js';
import { centsToEuroInput, formatCents, formatLocaleNumber, formatSignedCents, parseEurosToCents, parseLocaleDecimal } from '../utils/formatters.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
const data = ref({ positions: [], totals: {} });
const errorMessage = ref('');
const pricesCsv = ref('');
const form = reactive({ symbol: '', name: '', quantity: '', avgCostEuros: '', currentPriceEuros: '' });
const dividend = reactive({});
const priceEdit = reactive({});
const { isBusy, run: runBusy } = useActionBusy();
const positionSortOptions = [
  { value: 'symbol', label: 'Símbolo', get: (pos) => pos.symbol },
  { value: 'value', label: 'Valor', get: (pos) => pos.value_cents },
  { value: 'gain', label: 'Mais/menos-valia', get: (pos) => pos.gain_cents },
  { value: 'dividends', label: 'Dividendos', get: (pos) => pos.dividends_cents }
];
const { query: posQuery, sortValue: posSort, sortDir: posSortDir, page: posPage, visibleRows: visiblePositions, totalFiltered: posTotal, totalPages: posPages, toggleSortDir: togglePosSortDir } =
  useListControls(() => data.value.positions, { searchText: (pos) => `${pos.symbol} ${pos.name || ''}`, sortOptions: positionSortOptions, pageSize: 10 });
async function load() {
  errorMessage.value = '';
  try { data.value = await investmentService.list(); } catch (error) { errorMessage.value = error.message; }
}
async function addPosition() {
  errorMessage.value = '';
  const avg = parseEurosToCents(form.avgCostEuros); const current = parseEurosToCents(form.currentPriceEuros);
  const quantity = parseLocaleDecimal(form.quantity);
  if (quantity === null || quantity < 0 || avg === null || current === null) { errorMessage.value = t('Dados da posição inválidos.'); return; }
  await runBusy('position-create', async () => {
    try {
      await investmentService.create({ symbol: form.symbol.trim(), name: form.name.trim(), quantity, avg_cost_cents: avg, current_price_cents: current });
      Object.assign(form, { symbol: '', name: '', quantity: '', avgCostEuros: '', currentPriceEuros: '' });
      await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}
function startPriceEdit(position) {
  priceEdit[position.id] = centsToEuroInput(position.current_price_cents);
}
async function updatePrice(position) {
  errorMessage.value = '';
  const cents = parseEurosToCents(priceEdit[position.id]);
  if (cents === null || cents < 0) { errorMessage.value = t('Preço inválido para {0}.', [position.symbol]); return; }
  await runBusy(`price:${position.id}`, async () => {
    try {
      await investmentService.update(position.id, { current_price_cents: cents });
      delete priceEdit[position.id];
      await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function addDividend(position) {
  errorMessage.value = '';
  const cents = parseEurosToCents(dividend[position.id]);
  if (!cents || cents <= 0) { errorMessage.value = t('Dividendo inválido.'); return; }
  await runBusy(`dividend:${position.id}`, async () => {
    try {
      await investmentService.addDividend(position.id, { amount_cents: cents, date: localTodayISO() });
      dividend[position.id] = ''; await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function importPrices() {
  errorMessage.value = '';
  await runBusy('import-prices', async () => {
    try {
      const result = await investmentService.importPrices(pricesCsv.value);
      const notice = result.unknown.length ? t('Atualizadas {0}; símbolos desconhecidos: {1}', [result.updated, result.unknown.join(', ')]) : '';
      await load();
      errorMessage.value = notice;
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function remove(position) {
  if (!window.confirm(t('Eliminar a posição {0}?', [position.symbol]))) return;
  errorMessage.value = '';
  await runBusy(`position-delete:${position.id}`, async () => {
    try { await investmentService.delete(position.id); await load(); } catch (error) { errorMessage.value = error.message; }
  });
}
onMounted(load);
import PageHeader from '../components/layout/PageHeader.vue';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
import ListControls from '../components/layout/ListControls.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Mais')" parent-to="/mais" :title="t('Investimentos')" :description="t('Posições e dividendos locais. Preços manuais/importados — sem chamadas externas.')" />
    <ErrorSummary :message="errorMessage" />
    <p class="text-sm text-muted">{{ t('Totais de hoje, todas as posições; dividendos acumulados desde sempre.') }}</p>
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3" :aria-label="t('Totais de investimentos')">
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">{{ t('Valor atual') }}</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatCents(data.totals.value_cents || 0) }}</p></div>
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">{{ t('Custo') }}</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatCents(data.totals.cost_basis_cents || 0) }}</p></div>
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">{{ t('Mais/menos-valia') }}</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatSignedCents(data.totals.gain_cents || 0) }}</p></div>
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">{{ t('Dividendos') }}</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatCents(data.totals.dividends_cents || 0) }}</p></div>
    </section>
    <details class="rounded-xl border border-line bg-surface px-5 py-2">
      <summary class="cursor-pointer py-2 font-semibold text-ink">{{ t('Adicionar posição') }}</summary>
      <form class="grid pb-4 pt-2 grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="addPosition">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Símbolo') }} <input v-model="form.symbol" required type="text" :placeholder="t('VWCE')" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink uppercase" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">{{ t('Nome') }} <input v-model="form.name" type="text" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Quantidade') }} <input v-model="form.quantity" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Custo médio (€)') }} <input v-model="form.avgCostEuros" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Preço atual (€)') }} <input v-model="form.currentPriceEuros" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <button type="submit" :disabled="isBusy('position-create')" class="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">{{ isBusy('position-create') ? t('A guardar…') : t('Adicionar posição') }}</button>
    </form>
    </details>
    <section class="rounded-xl border border-line bg-surface p-5 space-y-3" aria-labelledby="precos-title">
      <h2 id="precos-title" class="text-base font-semibold text-ink">{{ t('Importar preços (colar CSV)') }}</h2>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Linhas SIMBOLO;preço') }} <textarea v-model="pricesCsv" rows="3" :placeholder="t('VWCE;125,40')" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <button type="button" :disabled="isBusy('import-prices')" class="min-h-11 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink-2" @click="importPrices">{{ isBusy('import-prices') ? t('A atualizar…') : t('Atualizar preços') }}</button>
    </section>
    <ListControls
      v-if="data.positions.length"
      v-model:query="posQuery" v-model:sort-value="posSort" v-model:page="posPage"
      :sort-dir="posSortDir" :sort-options="positionSortOptions" :total="posTotal" :total-pages="posPages"
      :search-label="t('Pesquisar posições')" @toggle-sort-dir="togglePosSortDir"
    />
    <section v-for="position in visiblePositions" :key="position.id" class="rounded-xl border border-line bg-surface p-5 space-y-2" :aria-label="t('Posição {0}', [position.symbol])">
      <div class="flex flex-wrap justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ position.symbol }} <span class="font-normal text-muted">{{ position.name }}</span></h2>
          <p class="text-sm text-muted">{{ position.quantity }} {{ t('un. · custo médio') }} {{ formatCents(position.avg_cost_cents) }} {{ t('· preço') }} {{ formatCents(position.current_price_cents) }}</p>
          <p class="text-sm text-ink">{{ t('Valor') }} {{ formatCents(position.value_cents) }} · {{ formatSignedCents(position.gain_cents) }} ({{ formatLocaleNumber(position.gain_percent, 1) }}{{ t('%) · dividendos') }} {{ formatCents(position.dividends_cents) }} {{ t('· retorno total') }} {{ formatLocaleNumber(position.total_return_percent, 1) }}%</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Atualizar preço de {0}', [position.symbol])" @click="startPriceEdit(position)">{{ t('Atualizar preço') }}</button>
          <button type="button" :disabled="isBusy(`position-delete:${position.id}`)" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Eliminar posição {0}', [position.symbol])" @click="remove(position)">{{ t('Eliminar') }}</button>
        </div>
      </div>
      <form v-if="priceEdit[position.id] !== undefined" class="flex flex-wrap gap-3 items-end" @submit.prevent="updatePrice(position)">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Preço atual de {0} (€)', [position.symbol]) }} <input v-model="priceEdit[position.id]" type="text" inputmode="decimal" :aria-label="t('Preço atual de {0} (€)', [position.symbol])" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <button type="submit" :disabled="isBusy(`price:${position.id}`)" class="min-h-11 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink">{{ isBusy(`price:${position.id}`) ? t('A guardar…') : t('Guardar preço') }}</button>
        <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2" @click="delete priceEdit[position.id]">{{ t('Cancelar') }}</button>
      </form>
      <form class="flex flex-wrap gap-3 items-end" @submit.prevent="addDividend(position)">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Dividendo recebido (€)') }} <input v-model="dividend[position.id]" type="text" inputmode="decimal" :aria-label="t('Dividendo recebido de {0} (€)', [position.symbol])" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <button type="submit" :disabled="isBusy(`dividend:${position.id}`)" class="min-h-11 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink" :aria-label="t('Registar dividendo de {0}', [position.symbol])">{{ isBusy(`dividend:${position.id}`) ? t('A guardar…') : t('Registar dividendo') }}</button>
      </form>
    </section>
    <p v-if="data.positions.length === 0" class="text-sm text-muted">{{ t('Sem posições ainda.') }}</p>
  </div>
</template>
