<script setup>
import { onMounted, reactive, ref } from 'vue';
import { investmentService } from '../services/investmentService.js';
import { formatCents, formatSignedCents, parseEurosToCents } from '../utils/formatters.js';
const data = ref({ positions: [], totals: {} });
const errorMessage = ref('');
const pricesCsv = ref('');
const form = reactive({ symbol: '', name: '', quantity: '', avgCostEuros: '', currentPriceEuros: '' });
const dividend = reactive({});
async function load() {
  try { data.value = await investmentService.list(); } catch (error) { errorMessage.value = error.message; }
}
async function addPosition() {
  const avg = parseEurosToCents(form.avgCostEuros); const current = parseEurosToCents(form.currentPriceEuros);
  const quantity = Number(String(form.quantity).replace(',', '.'));
  if (!Number.isFinite(quantity) || quantity < 0 || avg === null || current === null) { errorMessage.value = 'Dados da posição inválidos.'; return; }
  try {
    await investmentService.create({ symbol: form.symbol.trim(), name: form.name.trim(), quantity, avg_cost_cents: avg, current_price_cents: current });
    Object.assign(form, { symbol: '', name: '', quantity: '', avgCostEuros: '', currentPriceEuros: '' });
    await load();
  } catch (error) { errorMessage.value = error.message; }
}
async function updatePrice(position) {
  const cents = parseEurosToCents(window.prompt(`Preço atual de ${position.symbol} (€)`, (position.current_price_cents / 100).toFixed(2)));
  if (cents === null) return;
  try { await investmentService.update(position.id, { current_price_cents: cents }); await load(); }
  catch (error) { errorMessage.value = error.message; }
}
async function addDividend(position) {
  const cents = parseEurosToCents(dividend[position.id]);
  if (!cents || cents <= 0) { errorMessage.value = 'Dividendo inválido.'; return; }
  try {
    await investmentService.addDividend(position.id, { amount_cents: cents, date: new Date().toISOString().slice(0, 10) });
    dividend[position.id] = ''; await load();
  } catch (error) { errorMessage.value = error.message; }
}
async function importPrices() {
  try {
    const result = await investmentService.importPrices(pricesCsv.value);
    errorMessage.value = result.unknown.length ? `Atualizadas ${result.updated}; símbolos desconhecidos: ${result.unknown.join(', ')}` : '';
    await load();
  } catch (error) { errorMessage.value = error.message; }
}
async function remove(position) {
  if (!window.confirm(`Eliminar a posição ${position.symbol}?`)) return;
  try { await investmentService.delete(position.id); await load(); } catch (error) { errorMessage.value = error.message; }
}
onMounted(load);
</script>
<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-ink">Investimentos</h1>
      <p class="text-sm text-muted">Posições e dividendos locais. Preços manuais/importados — sem chamadas externas.</p>
    </div>
    <div v-if="errorMessage" class="rounded-lg bg-negative-soft border border-negative-line p-3 text-sm text-negative" role="alert">{{ errorMessage }}</div>
    <section class="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Totais de investimentos">
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">Valor atual</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatCents(data.totals.value_cents || 0) }}</p></div>
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">Custo</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatCents(data.totals.cost_basis_cents || 0) }}</p></div>
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">Mais/menos-valia</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatSignedCents(data.totals.gain_cents || 0) }}</p></div>
      <div class="rounded-xl border border-line bg-surface p-4"><p class="text-xs text-muted">Dividendos</p><p class="text-lg font-bold tabular-nums text-ink">{{ formatCents(data.totals.dividends_cents || 0) }}</p></div>
    </section>
    <form class="rounded-xl border border-line bg-surface p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end" @submit.prevent="addPosition">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Símbolo
        <input v-model="form.symbol" required type="text" placeholder="VWCE" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink uppercase" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">Nome
        <input v-model="form.name" type="text" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Quantidade
        <input v-model="form.quantity" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Custo médio (€)
        <input v-model="form.avgCostEuros" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Preço atual (€)
        <input v-model="form.currentPriceEuros" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <button type="submit" class="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">Adicionar posição</button>
    </form>
    <section class="rounded-xl border border-line bg-surface p-5 space-y-3" aria-labelledby="precos-title">
      <h2 id="precos-title" class="text-base font-semibold text-ink">Importar preços (colar CSV)</h2>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Linhas SIMBOLO;preço
        <textarea v-model="pricesCsv" rows="3" placeholder="VWCE;125,40" class="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
      <button type="button" class="min-h-10 rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink-2" @click="importPrices">Atualizar preços</button>
    </section>
    <section v-for="position in data.positions" :key="position.id" class="rounded-xl border border-line bg-surface p-5 space-y-2" :aria-label="`Posição ${position.symbol}`">
      <div class="flex flex-wrap justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ position.symbol }} <span class="font-normal text-muted">{{ position.name }}</span></h2>
          <p class="text-sm text-muted">{{ position.quantity }} un. · custo médio {{ formatCents(position.avg_cost_cents) }} · preço {{ formatCents(position.current_price_cents) }}</p>
          <p class="text-sm text-ink">Valor {{ formatCents(position.value_cents) }} · {{ formatSignedCents(position.gain_cents) }} ({{ position.gain_percent }}%) · dividendos {{ formatCents(position.dividends_cents) }} · retorno total {{ position.total_return_percent }}%</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="updatePrice(position)">Atualizar preço</button>
          <button type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="remove(position)">Eliminar</button>
        </div>
      </div>
      <form class="flex flex-wrap gap-3 items-end" @submit.prevent="addDividend(position)">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">Dividendo recebido (€)
          <input v-model="dividend[position.id]" type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" /></label>
        <button type="submit" class="min-h-10 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink">Registar dividendo</button>
      </form>
    </section>
    <p v-if="data.positions.length === 0" class="text-sm text-muted">Sem posições ainda.</p>
  </div>
</template>
