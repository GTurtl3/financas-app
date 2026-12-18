<script setup>
// Props & Emits
const props = defineProps({
  filters: { type: Object, required: true },
  accounts: { type: Array, default: () => [] },
  categories: { type: Array, default: () => [] },
  people: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] }
});

const emit = defineEmits(['apply', 'reset']);

// Helper Methods
function triggerApply() {
  emit('apply');
}

function triggerReset() {
  emit('reset');
}
</script>

<template>
  <div class="bg-surface rounded-xl border border-line p-4 shadow-sm space-y-3">
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
      <input aria-label="Pesquisar descrição"
        v-model="props.filters.search"
        type="text"
        placeholder="Pesquisar descrição..."
        class="lg:col-span-2 rounded-lg border border-line-strong px-3 py-2 text-sm focus:border-primary focus:outline-none"
        @keyup.enter="triggerApply"
      />

      <select
        v-model="props.filters.accountId"
        aria-label="Filtrar por conta"
        class="rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface focus:border-primary focus:outline-none"
        @change="triggerApply"
      >
        <option value="">Todas as contas</option>
        <option v-for="acc in accounts" :key="acc.id" :value="acc.id">{{ acc.name }}</option>
      </select>

      <select
        v-model="props.filters.categoryId"
        aria-label="Filtrar por categoria"
        class="rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface focus:border-primary focus:outline-none"
        @change="triggerApply"
      >
        <option value="">Todas as categorias</option>
        <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
      </select>

      <select
        v-model="props.filters.type"
        aria-label="Filtrar por tipo"
        class="rounded-lg border border-line-strong px-3 py-2 text-sm bg-surface focus:border-primary focus:outline-none"
        @change="triggerApply"
      >
        <option value="">Todos os tipos</option>
        <option value="EXPENSE">Despesa</option>
        <option value="INCOME">Receita</option>
        <option value="TRANSFER">Transferência</option>
        <option value="REFUND">Reembolso</option>
        <option value="DEBT_SETTLEMENT">Acerto Dívida</option>
      </select>

      <div class="flex gap-2">
        <button
          type="button"
          class="flex-1 rounded-lg bg-inkbtn text-inkbtn-ink px-3 py-2 text-sm font-medium hover:bg-inkbtn-hover"
          @click="triggerApply"
        >
          Filtrar
        </button>
        <button
          type="button"
          class="rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2 hover:bg-surface-2"
          @click="triggerReset"
        >
          Limpar
        </button>
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
      <select
        v-model="props.filters.personId"
        aria-label="Filtrar por perfil"
        class="min-h-[40px] rounded-lg border border-line-strong px-3 py-1.5 text-sm bg-surface focus:border-primary focus:outline-none"
        @change="triggerApply"
      >
        <option value="">Todos os perfis</option>
        <option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>

      <select
        v-model="props.filters.tagId"
        aria-label="Filtrar por tag"
        class="min-h-[40px] rounded-lg border border-line-strong px-3 py-1.5 text-sm bg-surface focus:border-primary focus:outline-none"
        @change="triggerApply"
      >
        <option value="">Todas as tags</option>
        <option v-for="t in tags" :key="t.id" :value="t.id">#{{ t.name }}</option>
      </select>

      <div class="flex items-center gap-2">
        <span class="text-xs text-muted shrink-0">De:</span>
        <input
          v-model="props.filters.startDate"
          type="date"
          aria-label="Data inicial"
          class="flex-1 min-h-[40px] rounded-lg border border-line-strong px-2.5 py-1 text-xs focus:border-primary focus:outline-none"
          @change="triggerApply"
        />
      </div>

      <div class="flex items-center gap-2">
        <span class="text-xs text-muted shrink-0">Até:</span>
        <input
          v-model="props.filters.endDate"
          type="date"
          aria-label="Data final"
          class="flex-1 min-h-[40px] rounded-lg border border-line-strong px-2.5 py-1 text-xs focus:border-primary focus:outline-none"
          @change="triggerApply"
        />
      </div>
    </div>

    <div class="flex items-center pt-1">
      <label class="inline-flex items-center gap-2 text-xs font-semibold text-ink-2 cursor-pointer min-h-[32px]">
        <input
          v-model="props.filters.uncategorized"
          type="checkbox"
          class="rounded border-line-strong text-positive focus:ring-focus"
          @change="triggerApply"
        />
        Apenas sem categoria
      </label>
    </div>
  </div>
</template>