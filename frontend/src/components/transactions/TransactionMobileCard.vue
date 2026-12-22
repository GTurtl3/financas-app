<script setup>
// Imports
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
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
    class="bg-surface rounded-xl border p-4 shadow-sm space-y-3 transition-colors"
    :class="selected ? 'border-primary ring-1 ring-primary' : 'border-line'"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="flex items-start gap-2.5 min-w-0">
        <label class="inline-flex min-h-11 min-w-11 items-center justify-center">
          <input
            type="checkbox"
            :checked="selected"
            :aria-label="t('Selecionar movimento {0}', [tx.description])"
            class="h-5 w-5 rounded border-line-strong text-positive"
            @change="emit('toggle-select', tx.id)"
          />
        </label>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-ink leading-snug break-words">{{ tx.description }}</p>
          <p class="text-xs text-muted mt-0.5">
            {{ formatDatePt(tx.date) }} · {{ tx.account_name }}
          </p>
        </div>
      </div>

      <p
        class="text-sm font-bold whitespace-nowrap shrink-0"
        :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'"
      >
        {{ formatCents(tx.amount) }}
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <span class="px-2 py-0.5 rounded-full text-xs font-medium border" :class="getTransactionTypeMeta(tx.type).badgeClass">
        {{ getTransactionTypeMeta(tx.type).label }}
      </span>
      <span v-if="tx.linked_transaction_id" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-2 text-muted text-xs">
        <Link2 class="w-3 h-3" /> {{ t('Ligado') }} </span>
      <span v-if="tx.person_name" class="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-xs font-semibold">
        {{ tx.person_name }}
      </span>
      <span
        v-for="tag in (tx.tags || [])"
        :key="tag.id"
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-surface-2 text-ink-2 border border-line"
      >
        <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: tag.color }" aria-hidden="true"></span>
        #{{ tag.name }}
      </span>
    </div>

    <div class="pt-2 border-t border-line flex items-center justify-between gap-2">
      <select
        :value="tx.category_id || ''"
        :aria-label="t('Categoria de {0}', [tx.description])"
        class="flex-1 min-h-11 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs text-ink-2 focus:border-primary"
        @change="emit('change-category', tx, $event)"
      >
        <option value="">{{ t('Sem categoria') }}</option>
        <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
      </select>

      <div class="flex items-center gap-1 shrink-0">
        <button
          type="button"
          :title="t('Ligar {0} a outro movimento', [tx.description])"
          :aria-label="t('Ligar {0} a outro movimento', [tx.description])"
          class="min-w-11 min-h-11 rounded-lg flex items-center justify-center text-info hover:bg-info-soft"
          @click="emit('link', tx)"
        >
          <Link2 class="w-4 h-4" />
        </button>
        <button
          type="button"
          :title="t('Dividir {0} com pessoas', [tx.description])"
          :aria-label="t('Dividir {0} com pessoas', [tx.description])"
          class="min-w-11 min-h-11 rounded-lg flex items-center justify-center text-accent hover:bg-accent-soft"
          @click="emit('split', tx)"
        >
          <Users class="w-4 h-4" />
        </button>
        <button
          type="button"
          :title="t('Editar movimento {0}', [tx.description])"
          :aria-label="t('Editar movimento {0}', [tx.description])"
          class="min-w-11 min-h-11 rounded-lg flex items-center justify-center text-ink-2 hover:bg-surface-2"
          @click="emit('edit', tx)"
        >
          <Pencil class="w-4 h-4" />
        </button>
        <button
          type="button"
          :title="t('Eliminar movimento {0}', [tx.description])"
          :aria-label="t('Eliminar movimento {0}', [tx.description])"
          class="min-w-11 min-h-11 rounded-lg flex items-center justify-center text-negative hover:bg-negative-soft"
          @click="emit('delete', tx)"
        >
          <Trash2 class="w-4 h-4" />
        </button>
      </div>
    </div>
  </article>
</template>