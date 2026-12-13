<script setup>
// Imports
import { ref, watch } from 'vue';
import { Layers, Check } from 'lucide-vue-next';
import { transactionService } from '../../services/transactionService.js';
import { ruleService } from '../../services/ruleService.js';
import { personService } from '../../services/personService.js';
import { formatCents } from '../../utils/formatters.js';

// Props & Emits
const props = defineProps({
  open: { type: Boolean, default: false },
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'applied']);

// Variables
const loading = ref(false);
const errorMessage = ref('');
const feedbackMessage = ref('');
const totalUncategorized = ref(0);
const groups = ref([]);

// Helper Methods
function toEntityTitleCase(text) {
  return String(text || '')
    .toLowerCase()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function decorateGroup(group) {
  return {
    ...group,
    selectedCategoryId: '',
    createRule: true,
    createEntity: false,
    applying: false
  };
}

async function loadGroups() {
  loading.value = true;
  errorMessage.value = '';
  feedbackMessage.value = '';
  try {
    const res = await transactionService.getUncategorizedGroups();
    totalUncategorized.value = res.totalUncategorized;
    groups.value = res.groups.map(decorateGroup);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    loading.value = false;
  }
}

// Main Logic
async function handleApplyGroup(group) {
  if (!group.selectedCategoryId) return;
  group.applying = true;
  errorMessage.value = '';

  try {
    const categoryId = Number(group.selectedCategoryId);
    await transactionService.bulkUpdate({
      ids: group.transactionIds,
      category_id: categoryId
    });

    if (group.createRule) {
      await ruleService.create({
        keyword: group.entityKey,
        match_type: 'CONTAINS',
        category_id: categoryId
      });
    }

    if (group.createEntity) {
      await personService.bulkCreate([
        { name: toEntityTitleCase(group.entityKey), type: 'ENTITY' }
      ]);
    }

    groups.value = groups.value.filter((g) => g.entityKey !== group.entityKey);
    totalUncategorized.value = Math.max(0, totalUncategorized.value - group.count);

    const extras = [];
    if (group.createRule) extras.push('regra criada');
    if (group.createEntity) extras.push('entidade criada');
    const suffix = extras.length > 0 ? ` (${extras.join(', ')})` : '';
    feedbackMessage.value = `"${group.entityKey}" (${group.count} mov.) categorizado${suffix}.`;

    emit('applied');
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    group.applying = false;
  }
}

// Lifecycle
watch(() => props.open, (isOpen) => {
  if (isOpen) loadGroups();
});
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
    <div class="w-full max-w-5xl rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] flex flex-col">
      <div class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Layers class="w-5 h-5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-slate-900">Categorizar Backlog por Entidade</h2>
            <p class="text-xs text-slate-500">
              {{ totalUncategorized }} movimento(s) sem categoria agrupados em {{ groups.length }} entidade(s)
            </p>
          </div>
        </div>
        <button type="button" class="text-slate-400 hover:text-slate-600" @click="emit('close')">✕</button>
      </div>

      <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
        {{ errorMessage }}
      </div>

      <div v-if="feedbackMessage" class="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
        {{ feedbackMessage }}
      </div>

      <div class="flex-1 overflow-y-auto border border-slate-200 rounded-xl">
        <div v-if="loading" class="p-8 text-sm text-slate-500 text-center">
          A agrupar movimentos sem categoria...
        </div>

        <div v-else-if="groups.length === 0" class="p-8 text-sm text-slate-500 text-center">
          Todos os movimentos elegíveis já estão categorizados!
        </div>

        <table v-else class="w-full text-left text-sm">
          <thead class="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 sticky top-0">
            <tr>
              <th class="px-4 py-2.5">Entidade</th>
              <th class="px-4 py-2.5 text-center">Qtd.</th>
              <th class="px-4 py-2.5 text-right">Total</th>
              <th class="px-4 py-2.5">Categoria</th>
              <th class="px-4 py-2.5 text-center">Regra Auto</th>
              <th class="px-4 py-2.5 text-center">Criar Entidade</th>
              <th class="px-4 py-2.5 text-right">Ação</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="group in groups" :key="group.entityKey" class="hover:bg-slate-50">
              <td class="px-4 py-3 max-w-xs">
                <p class="font-semibold text-slate-900">{{ group.entityKey }}</p>
                <p class="text-xs text-slate-400 truncate" :title="group.sampleDescription">
                  Ex.: {{ group.sampleDescription }}
                </p>
              </td>
              <td class="px-4 py-3 text-center">
                <span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                  {{ group.count }}
                </span>
              </td>
              <td
                class="px-4 py-3 text-right font-semibold whitespace-nowrap"
                :class="group.totalAmount >= 0 ? 'text-emerald-600' : 'text-slate-900'"
              >
                {{ formatCents(group.totalAmount) }}
              </td>
              <td class="px-4 py-3">
                <select
                  v-model="group.selectedCategoryId"
                  class="w-full min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Selecionar categoria...</option>
                  <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
                </select>
              </td>
              <td class="px-4 py-3 text-center">
                <input
                  v-model="group.createRule"
                  type="checkbox"
                  title="Criar regra automática para esta palavra-chave"
                  class="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
              </td>
              <td class="px-4 py-3 text-center">
                <input
                  v-model="group.createEntity"
                  type="checkbox"
                  title="Criar perfil de Entidade em Pessoas & Entidades"
                  class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
              </td>
              <td class="px-4 py-3 text-right">
                <button
                  type="button"
                  :disabled="!group.selectedCategoryId || group.applying"
                  class="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                  @click="handleApplyGroup(group)"
                >
                  <Check class="w-3.5 h-3.5" />
                  {{ group.applying ? '...' : 'Aplicar' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex justify-end">
        <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50" @click="emit('close')">
          Fechar
        </button>
      </div>
    </div>
  </div>
</template>