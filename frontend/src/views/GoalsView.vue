<script setup>
import { useI18n } from '../i18n/index.js';
const { t } = useI18n();
import { onMounted, reactive, ref } from 'vue';
import { goalService } from '../services/goalService.js';
import { accountService } from '../services/accountService.js';
import { formatCents, parseEurosToCents } from '../utils/formatters.js';
const goals = ref([]); const accounts = ref([]); const errorMessage = ref('');
const form = reactive({ name: '', targetEuros: '', deadline: '', account_id: '' });
const contribution = reactive({});
async function load() {
  try { [goals.value, accounts.value] = await Promise.all([goalService.list(), accountService.getAll()]); }
  catch (error) { errorMessage.value = error.message; }
}
async function addGoal() {
  const cents = parseEurosToCents(form.targetEuros);
  if (!cents || cents <= 0) { errorMessage.value = t('Meta inválida.'); return; }
  try {
    await goalService.create({ name: form.name.trim(), target_cents: cents, deadline: form.deadline || null, account_id: form.account_id ? Number(form.account_id) : null });
    form.name = ''; form.targetEuros = ''; form.deadline = ''; await load();
  } catch (error) { errorMessage.value = error.message; }
}
async function addContribution(goal) {
  const cents = parseEurosToCents(contribution[goal.id]);
  if (!cents) { errorMessage.value = t('Contribuição inválida.'); return; }
  try {
    await goalService.addContribution(goal.id, { amount_cents: cents, date: new Date().toISOString().slice(0, 10) });
    contribution[goal.id] = ''; await load();
  } catch (error) { errorMessage.value = error.message; }
}
async function removeGoal(goal) {
  if (!window.confirm(t('Eliminar o objetivo "{0}"?', [goal.name]))) return;
  try { await goalService.delete(goal.id); await load(); } catch (error) { errorMessage.value = error.message; }
}
onMounted(load);
import PageHeader from '../components/layout/PageHeader.vue';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :title="t('Objetivos de poupança')" :description="t('Metas com prazo, contribuições, progresso e previsão ao ritmo atual.')" />
    <ErrorSummary :message="errorMessage" />
    <details class="rounded-xl border border-line bg-surface px-5 py-2">
      <summary class="cursor-pointer py-2 font-semibold text-ink">{{ t('Criar objetivo') }}</summary>
      <form class="grid pb-4 pt-2 grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="addGoal">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">{{ t('Nome') }} <input v-model="form.name" required type="text" :placeholder="t('Ex.: Fundo de emergência')" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Meta (€)') }} <input v-model="form.targetEuros" required type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Prazo (opcional)') }} <input v-model="form.deadline" type="date" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Conta (opcional)') }} <select v-model="form.account_id" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink">
          <option value="">—</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </select>
      </label>
      <button type="submit" class="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">{{ t('Criar objetivo') }}</button>
    </form>
    </details>
    <section v-for="goal in goals" :key="goal.id" class="rounded-xl border border-line bg-surface p-5 space-y-3" :aria-label="t('Objetivo {0}', [goal.name])">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ goal.name }} <span v-if="goal.achieved" class="text-positive-strong">{{ t('· atingido ✓') }}</span></h2>
          <p class="text-sm text-muted">{{ formatCents(goal.saved_cents) }} de {{ formatCents(goal.target_cents) }} {{ t('· faltam') }} {{ formatCents(goal.remaining_cents) }}<span v-if="goal.deadline"> {{ t('· prazo') }} {{ goal.deadline }}</span></p>
          <p class="text-sm text-muted">{{ t('Ritmo:') }} {{ formatCents(goal.monthly_pace_cents) }}{{ t('/mês') }}<span v-if="goal.forecast_date"> {{ t('· previsão:') }} {{ goal.forecast_date }}</span><span v-if="goal.required_monthly_cents"> {{ t('· necessário:') }} {{ formatCents(goal.required_monthly_cents) }}{{ t('/mês') }}</span></p>
        </div>
        <button type="button" class="min-h-10 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" @click="removeGoal(goal)">{{ t('Eliminar') }}</button>
      </div>
      <div class="h-3 rounded-full bg-surface-2" role="progressbar" :aria-valuenow="goal.progress_percent" aria-valuemin="0" aria-valuemax="100" :aria-label="`Progresso ${goal.progress_percent}%`">
        <div class="h-3 rounded-full bg-primary" :style="{ width: `${Math.min(100, goal.progress_percent)}%` }" />
      </div>
      <p class="text-xs text-muted">{{ goal.progress_percent }}{{ t('% da meta') }}</p>
      <form class="flex flex-wrap gap-3 items-end" @submit.prevent="addContribution(goal)">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Nova contribuição (€)') }} <input v-model="contribution[goal.id]" type="text" inputmode="decimal" class="min-h-10 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </label>
        <button type="submit" class="min-h-10 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink">{{ t('Adicionar') }}</button>
      </form>
      <ul v-if="goal.contributions.length" class="text-sm text-muted space-y-1">
        <li v-for="item in goal.contributions" :key="item.id">{{ item.date }} · {{ formatCents(item.amount_cents) }}<span v-if="item.transaction_id"> {{ t('· movimento #') }}{{ item.transaction_id }}</span></li>
      </ul>
    </section>
    <p v-if="goals.length === 0" class="text-sm text-muted">{{ t('Sem objetivos ainda. Cria o primeiro acima.') }}</p>
  </div>
</template>
