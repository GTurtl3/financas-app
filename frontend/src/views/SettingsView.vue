<script setup>
// Imports
import { onMounted, ref } from 'vue';
import { accountService } from '../services/accountService.js';
import { categoryService } from '../services/categoryService.js';
import { ruleService } from '../services/ruleService.js';
import AccountsSettingsTab from '../components/settings/AccountsSettingsTab.vue';
import CategoriesSettingsTab from '../components/settings/CategoriesSettingsTab.vue';
import RulesSettingsTab from '../components/settings/RulesSettingsTab.vue';

// Variables
const activeTab = ref('RULES');
const accounts = ref([]);
const categories = ref([]);
const rules = ref([]);
const errorMessage = ref('');
const successMessage = ref('');

// Helper Methods
function showSuccess(msg) {
  errorMessage.value = '';
  successMessage.value = msg;
  setTimeout(() => { successMessage.value = ''; }, 5000);
}

function showError(msg) {
  successMessage.value = '';
  errorMessage.value = msg;
}

// Main Logic
async function loadAllData() {
  try {
    const [accList, catList, ruleList] = await Promise.all([
      accountService.getAll(),
      categoryService.getAll(),
      ruleService.getAll()
    ]);
    accounts.value = accList;
    categories.value = catList;
    rules.value = ruleList;
  } catch (error) {
    showError(error.message);
  }
}

// Lifecycle
onMounted(loadAllData);
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-slate-900">Configurações</h1>
      <p class="text-sm text-slate-500">Gere contas, categorias e regras de auto-categorização</p>
    </div>

    <div class="border-b border-slate-200 flex gap-6 text-sm font-medium">
      <button
        type="button"
        class="pb-3 border-b-2 transition-colors"
        :class="activeTab === 'RULES' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-900'"
        @click="activeTab = 'RULES'"
      >
        Regras Automáticas ({{ rules.length }})
      </button>
      <button
        type="button"
        class="pb-3 border-b-2 transition-colors"
        :class="activeTab === 'CATEGORIES' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-900'"
        @click="activeTab = 'CATEGORIES'"
      >
        Categorias ({{ categories.length }})
      </button>
      <button
        type="button"
        class="pb-3 border-b-2 transition-colors"
        :class="activeTab === 'ACCOUNTS' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-900'"
        @click="activeTab = 'ACCOUNTS'"
      >
        Contas ({{ accounts.length }})
      </button>
    </div>

    <div v-if="errorMessage" class="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
      {{ errorMessage }}
    </div>

    <div v-if="successMessage" class="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
      {{ successMessage }}
    </div>

    <RulesSettingsTab
      v-if="activeTab === 'RULES'"
      :rules="rules"
      :categories="categories"
      :accounts="accounts"
      @refresh="loadAllData"
      @error="showError"
      @success="showSuccess"
    />

    <CategoriesSettingsTab
      v-else-if="activeTab === 'CATEGORIES'"
      :categories="categories"
      @refresh="loadAllData"
      @error="showError"
    />

    <AccountsSettingsTab
      v-else
      :accounts="accounts"
      @refresh="loadAllData"
      @error="showError"
    />
  </div>
</template>