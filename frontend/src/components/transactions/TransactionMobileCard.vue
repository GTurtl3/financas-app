<script setup>
// Imports
import { Link2, Users, Pencil, Trash2 } from 'lucide-vue-next';
import { formatCents, formatDatePt, getTransactionTypeMeta } from '../../utils/formatters.js';

// Props & Emits
defineProps({
  tx: { type: Object, required: true },
  categories: { type: Array, default: () => [] },
  selected: { type: Boolean, default: false }
});

const emit = defineEmits(['toggle-select', 'change-category', 'link', 'split', 'edit', 'delete']);
</script>

<template>
  <article
    class="bg-white rounded-xl border p-4 shadow-sm space-y-3 transition-colors"
    :class="selected ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-slate-200'"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="flex items-start gap-2.5 min-w-0">
        <input
          type="checkbox"
          :checked="selected"
          aria-label="Selecionar movimento"
          class="mt-1 w-4 h-4 rounded border-slate-300 text-emerald-600"
          @change="emit('toggle-select', tx.id)"
        />
        <div class="min-w-0">
          <p class="text-sm font-semibold text-slate-900 leading-snug break-words">{{ tx.description }}</p>
          <p class="text-xs text-slate-600 mt-0.5">
            {{ formatDatePt(tx.date) }} · {{ tx.account_name }}
          </p>
        </div>
      </div>

      <p
        class="text-sm font-bold whitespace-nowrap shrink-0"
        :class="tx.amount >= 0 ? 'text-emerald-700' : 'text-slate-900'"
      >
        {{ formatCents(tx.amount) }}
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <span class="px-2 py-0.5 rounded-full text-[11px] font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
        {{ getTransactionTypeMeta(tx.type).label }}
      </span>
      <span v-if="tx.linked_transaction_id" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px]">
        <Link2 class="w-3 h-3" /> Ligado
      </span>
      <span v-if="tx.person_name" class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 text-[11px] font-semibold">
        {{ tx.person_name }}
      </span>
      <span
        v-for="tag in (tx.tags || [])"
        :key="tag.id"
        class="px-2 py-0.5 rounded-full text-[11px] font-semibold text-white"
        :style="{ backgroundColor: tag.color }"
      >
        #{{ tag.name }}
      </span>
    </div>

    <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
      <select
        :value="tx.category_id || ''"
        aria-label="Categoria do movimento"
        class="flex-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
        @change="emit('change-category', tx, $event)"
      >
        <option value="">Sem categoria</option>
        <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
      </select>

      <div class="flex items-center gap-1 shrink-0">
        <button
          type="button"
          title="Ligar par"
          class="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-sky-700 hover:bg-sky-50"
          @click="emit('link', tx)"
        >
          <Link2 class="w-4 h-4" />
        </button>
        <button
          type="button"
          title="Dividir"
          class="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-indigo-700 hover:bg-indigo-50"
          @click="emit('split', tx)"
        >
          <Users class="w-4 h-4" />
        </button>
        <button
          type="button"
          title="Editar"
          class="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-slate-100"
          @click="emit('edit', tx)"
        >
          <Pencil class="w-4 h-4" />
        </button>
        <button
          type="button"
          title="Eliminar"
          class="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-rose-700 hover:bg-rose-50"
          @click="emit('delete', tx)"
        >
          <Trash2 class="w-4 h-4" />
        </button>
      </div>
    </div>
  </article>
</template>