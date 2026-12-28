<script setup>
import { useI18n } from '../i18n/index.js';
import { localTodayISO } from '../utils/localDate.js';
const { t } = useI18n();
import { onMounted, reactive, ref } from 'vue';
import { goalService } from '../services/goalService.js';
import { accountService } from '../services/accountService.js';
import { formatCents, formatDatePt, formatLocaleNumber, parseEurosToCents, centsToEuroInput } from '../utils/formatters.js';
import { useActionBusy } from '../composables/useActionBusy.js';
import { useListControls } from '../composables/useListControls.js';
const goals = ref([]); const accounts = ref([]); const errorMessage = ref('');
const form = reactive({ name: '', targetEuros: '', deadline: '', account_id: '' });
const contribution = reactive({});
const editingGoalId = ref(null);
const formOpen = ref(false);
const { isBusy, run: runBusy } = useActionBusy();
const goalSortOptions = [
  { value: 'name', label: 'Nome', get: (g) => g.name },
  { value: 'progress', label: 'Progresso', get: (g) => g.progress_percent },
  { value: 'deadline', label: 'Prazo', get: (g) => g.deadline || '' },
  { value: 'remaining', label: 'Em falta', get: (g) => g.remaining_cents }
];
const { query: goalQuery, sortValue: goalSort, sortDir: goalSortDir, page: goalPage, visibleRows: visibleGoals, totalFiltered: goalTotal, totalPages: goalPages, toggleSortDir: toggleGoalSortDir } =
  useListControls(goals, { searchText: (g) => g.name, sortOptions: goalSortOptions, pageSize: 10 });
// Contribuições: mostrar as mais recentes primeiro, paginadas por objetivo.
const contributionLimit = reactive({});
function visibleContributions(goal) {
  const limit = contributionLimit[goal.id] || 10;
  return [...goal.contributions].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, limit);
}
async function load() {
  errorMessage.value = '';
  try { [goals.value, accounts.value] = await Promise.all([goalService.list(), accountService.getAll()]); }
  catch (error) { errorMessage.value = error.message; }
}
function resetForm() {
  editingGoalId.value = null;
  Object.assign(form, { name: '', targetEuros: '', deadline: '', account_id: '' });
}
function startEditGoal(goal) {
  editingGoalId.value = goal.id;
  Object.assign(form, {
    name: goal.name, targetEuros: centsToEuroInput(goal.target_cents),
    deadline: goal.deadline || '', account_id: goal.account_id || ''
  });
  formOpen.value = true;
}
async function addGoal() {
  errorMessage.value = '';
  const cents = parseEurosToCents(form.targetEuros);
  if (!cents || cents <= 0) { errorMessage.value = t('Meta inválida.'); return; }
  const payload = { name: form.name.trim(), target_cents: cents, deadline: form.deadline || null, account_id: form.account_id ? Number(form.account_id) : null };
  await runBusy('goal-save', async () => {
    try {
      if (editingGoalId.value) await goalService.update(editingGoalId.value, payload);
      else await goalService.create(payload);
      resetForm(); await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function addContribution(goal) {
  errorMessage.value = '';
  const cents = parseEurosToCents(contribution[goal.id]);
  if (!cents) { errorMessage.value = t('Contribuição inválida.'); return; }
  await runBusy(`contribution:${goal.id}`, async () => {
    try {
      await goalService.addContribution(goal.id, { amount_cents: cents, date: localTodayISO() });
      contribution[goal.id] = ''; await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}
async function removeContribution(goal, item) {
  if (!window.confirm(t('Eliminar a contribuição de {0} em {1} para "{2}"?', [formatCents(item.amount_cents), formatDatePt(item.date), goal.name]))) return;
  errorMessage.value = '';
  await runBusy(`contribution-delete:${item.id}`, async () => {
    try { await goalService.deleteContribution(item.id); await load(); } catch (error) { errorMessage.value = error.message; }
  });
}
async function removeGoal(goal) {
  if (!window.confirm(t('Eliminar o objetivo "{0}"?', [goal.name]))) return;
  errorMessage.value = '';
  await runBusy(`goal-delete:${goal.id}`, async () => {
    try {
      await goalService.delete(goal.id);
      if (editingGoalId.value === goal.id) resetForm();
      await load();
    } catch (error) { errorMessage.value = error.message; }
  });
}
onMounted(load);
import PageHeader from '../components/layout/PageHeader.vue';
import ErrorSummary from '../components/layout/ErrorSummary.vue';
import ListControls from '../components/layout/ListControls.vue';
</script>
<template>
  <div class="space-y-6">
    <PageHeader :parent-label="t('Mais')" parent-to="/mais" :title="t('Objetivos de poupança')" :description="t('Metas com prazo, contribuições, progresso e previsão ao ritmo atual.')" />
    <ErrorSummary :message="errorMessage" />
    <details class="rounded-xl border border-line bg-surface px-5 py-2" :open="formOpen" @toggle="formOpen = $event.target.open">
      <summary class="cursor-pointer py-2 font-semibold text-ink">{{ editingGoalId ? t('Editar objetivo') : t('Criar objetivo') }}</summary>
      <form class="grid pb-4 pt-2 grid-cols-1 sm:grid-cols-5 gap-3 items-end" @submit.prevent="addGoal">
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2 sm:col-span-2">{{ t('Nome') }} <input v-model="form.name" required type="text" :placeholder="t('Ex.: Fundo de emergência')" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Meta (€)') }} <input v-model="form.targetEuros" required type="text" inputmode="decimal" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Prazo (opcional)') }} <input v-model="form.deadline" type="date" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
      </label>
      <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Conta (opcional)') }} <select v-model="form.account_id" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink">
          <option value="">—</option>
          <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
        </select>
      </label>
      <span class="flex gap-2">
        <button type="submit" :disabled="isBusy('goal-save')" class="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-ink">{{ isBusy('goal-save') ? t('A guardar…') : editingGoalId ? t('Guardar alterações') : t('Criar objetivo') }}</button>
        <button v-if="editingGoalId" type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2" @click="resetForm">{{ t('Cancelar') }}</button>
      </span>
    </form>
    </details>
    <ListControls
      v-if="goals.length"
      v-model:query="goalQuery" v-model:sort-value="goalSort" v-model:page="goalPage"
      :sort-dir="goalSortDir" :sort-options="goalSortOptions" :total="goalTotal" :total-pages="goalPages"
      :search-label="t('Pesquisar objetivos')" @toggle-sort-dir="toggleGoalSortDir"
    />
    <section v-for="goal in visibleGoals" :key="goal.id" class="rounded-xl border border-line bg-surface p-5 space-y-3" :aria-label="t('Objetivo {0}', [goal.name])">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink">{{ goal.name }} <span v-if="goal.achieved" class="text-positive-strong">{{ t('· atingido ✓') }}</span></h2>
          <p class="text-sm text-muted">{{ t('{0} de {1}', [formatCents(goal.saved_cents), formatCents(goal.target_cents)]) }} {{ t('· faltam') }} {{ formatCents(goal.remaining_cents) }}<span v-if="goal.deadline"> {{ t('· prazo') }} {{ formatDatePt(goal.deadline) }}</span></p>
          <p class="text-sm text-muted">{{ t('Ritmo (média mensal desde a primeira contribuição):') }} {{ formatCents(goal.monthly_pace_cents) }}{{ t('/mês') }}<span v-if="goal.forecast_date"> {{ t('· previsão:') }} {{ formatDatePt(goal.forecast_date) }}</span><span v-if="goal.required_monthly_cents"> {{ t('· necessário até ao prazo:') }} {{ formatCents(goal.required_monthly_cents) }}{{ t('/mês') }}</span></p>
        </div>
        <span class="flex gap-2">
          <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Editar objetivo {0}', [goal.name])" @click="startEditGoal(goal)">{{ t('Editar') }}</button>
          <button type="button" :disabled="isBusy(`goal-delete:${goal.id}`)" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Eliminar objetivo {0}', [goal.name])" @click="removeGoal(goal)">{{ t('Eliminar') }}</button>
        </span>
      </div>
      <div class="h-3 rounded-full bg-surface-2" role="progressbar" :aria-valuenow="goal.progress_percent" aria-valuemin="0" aria-valuemax="100" :aria-label="t('Progresso de {0}: {1}% da meta', [goal.name, goal.progress_percent])">
        <div class="h-3 rounded-full bg-primary" :style="{ width: `${Math.min(100, goal.progress_percent)}%` }" />
      </div>
      <p class="text-xs text-muted">{{ formatLocaleNumber(goal.progress_percent, 1) }}{{ t('% da meta') }}</p>
      <form class="flex flex-wrap gap-3 items-end" @submit.prevent="addContribution(goal)">
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-2">{{ t('Nova contribuição (€)') }} <input v-model="contribution[goal.id]" type="text" inputmode="decimal" :aria-label="t('Nova contribuição para {0} (€)', [goal.name])" class="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink" />
        </label>
        <button type="submit" :disabled="isBusy(`contribution:${goal.id}`)" class="min-h-11 rounded-lg bg-inkbtn px-4 py-2 text-sm font-medium text-inkbtn-ink" :aria-label="t('Adicionar contribuição a {0}', [goal.name])">{{ isBusy(`contribution:${goal.id}`) ? t('A guardar…') : t('Adicionar') }}</button>
      </form>
      <div v-if="goal.contributions.length" class="space-y-1">
        <p class="text-xs font-medium text-muted">{{ t('Contribuições mais recentes primeiro ({0} no total, desde sempre)', [goal.contributions.length]) }}</p>
        <ul class="text-sm text-muted space-y-1">
          <li v-for="item in visibleContributions(goal)" :key="item.id" class="flex items-center justify-between gap-3">
            <span>{{ formatDatePt(item.date) }} · {{ formatCents(item.amount_cents) }}<span v-if="item.transaction_id"> {{ t('· movimento #') }}{{ item.transaction_id }}</span></span>
            <button type="button" class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2" :aria-label="t('Eliminar contribuição de {0} em {1} para {2}', [formatCents(item.amount_cents), formatDatePt(item.date), goal.name])" @click="removeContribution(goal, item)">{{ t('Eliminar') }}</button>
          </li>
        </ul>
        <button
          v-if="goal.contributions.length > visibleContributions(goal).length"
          type="button"
          class="min-h-11 rounded-lg border border-line-strong px-3 py-1 text-xs text-ink-2"
          :aria-label="t('Mostrar mais contribuições de {0}', [goal.name])"
          @click="contributionLimit[goal.id] = (contributionLimit[goal.id] || 10) + 10"
        >{{ t('Mostrar mais') }}</button>
      </div>
    </section>
    <p v-if="goals.length === 0" class="text-sm text-muted">{{ t('Sem objetivos ainda. Cria o primeiro acima.') }}</p>
  </div>
</template>
