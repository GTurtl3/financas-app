<script setup>
// Cartão de movimento em ecrãs pequenos (Ui* do design system).
import { Link2, Users, Pencil, Trash2 } from 'lucide-vue-next';
import { useI18n } from '../../i18n/index.js';
import { formatCents, formatDatePt, getTransactionTypeMeta, maskSensitiveText } from '../../utils/formatters.js';
import UiBadge from '../ui/UiBadge.vue';
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import UiCheckbox from '../ui/UiCheckbox.vue';
import UiSelect from '../ui/UiSelect.vue';
const { t } = useI18n();

// Props & Emits
defineProps({
  tx: { type: Object, required: true },
  categories: { type: Array, default: () => [] },
  selected: { type: Boolean, default: false }
});
const emit = defineEmits(['toggle-select', 'change-category', 'link', 'split', 'edit', 'delete']);
</script>

<template>
  <UiCard as="article" :padded="false" class="space-y-3 p-4 transition-colors"
    :class="selected ? 'border-primary ring-1 ring-primary' : ''">
    <div class="flex items-start justify-between gap-3">
      <div class="flex items-start gap-2.5 min-w-0">
        <UiCheckbox class="min-w-11 justify-center" :model-value="selected"
          :aria-label="t('Selecionar movimento {0}', [maskSensitiveText(tx.description)])"
          @change="emit('toggle-select', tx.id)" />
        <div class="min-w-0">
          <p class="text-sm font-semibold text-ink leading-snug break-words">{{ maskSensitiveText(tx.description) }}</p>
          <p class="text-xs text-muted mt-0.5">
            {{ formatDatePt(tx.date) }} · {{ maskSensitiveText(tx.account_name) }}
          </p>
        </div>
      </div>
      <p class="privacy-sensitive tabular-nums text-sm font-bold whitespace-nowrap shrink-0"
        :class="tx.amount >= 0 ? 'text-positive' : 'text-ink'">
        {{ formatCents(tx.amount) }}
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <UiBadge :class="getTransactionTypeMeta(tx.type).badgeClass">
        {{ getTransactionTypeMeta(tx.type).label }}
      </UiBadge>
      <UiBadge v-if="tx.linked_transaction_id" class="text-muted">
        <Link2 class="w-3 h-3" aria-hidden="true" /> {{ t('Ligado') }}
      </UiBadge>
      <UiBadge v-if="tx.person_name" variant="accent" class="font-semibold">{{ maskSensitiveText(tx.person_name) }}</UiBadge>
      <UiBadge v-for="tag in (tx.tags || [])" :key="tag.id" class="font-semibold">
        <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: tag.color }" aria-hidden="true"></span>
        #{{ tag.name }}
      </UiBadge>
    </div>

    <div class="pt-2 border-t border-line flex items-center justify-between gap-2">
      <UiSelect class="flex-1" :model-value="tx.category_id || ''"
        :aria-label="t('Categoria de {0}', [maskSensitiveText(tx.description)])"
        input-class="px-2.5 py-1.5 text-xs text-ink-2"
        @change="(value, event) => emit('change-category', tx, value, event)">
        <option value="">{{ t('Sem categoria') }}</option>
        <option v-for="cat in categories" :key="cat.id" :value="cat.id">{{ cat.name }}</option>
      </UiSelect>
      <div class="flex items-center gap-1 shrink-0">
        <UiButton variant="icon" class="text-info hover:bg-info-soft"
          :title="t('Ligar {0} a outro movimento', [maskSensitiveText(tx.description)])"
          :aria-label="t('Ligar {0} a outro movimento', [maskSensitiveText(tx.description)])" @click="emit('link', tx)">
          <Link2 class="w-4 h-4" aria-hidden="true" />
        </UiButton>
        <UiButton variant="icon" class="text-accent hover:bg-accent-soft"
          :title="t('Dividir {0} com pessoas', [maskSensitiveText(tx.description)])"
          :aria-label="t('Dividir {0} com pessoas', [maskSensitiveText(tx.description)])" @click="emit('split', tx)">
          <Users class="w-4 h-4" aria-hidden="true" />
        </UiButton>
        <UiButton variant="icon" class="text-ink-2 hover:bg-surface-2"
          :title="t('Editar movimento {0}', [maskSensitiveText(tx.description)])"
          :aria-label="t('Editar movimento {0}', [maskSensitiveText(tx.description)])" @click="emit('edit', tx)">
          <Pencil class="w-4 h-4" aria-hidden="true" />
        </UiButton>
        <UiButton variant="icon" class="text-negative hover:bg-negative-soft"
          :title="t('Eliminar movimento {0}', [maskSensitiveText(tx.description)])"
          :aria-label="t('Eliminar movimento {0}', [maskSensitiveText(tx.description)])" @click="emit('delete', tx)">
          <Trash2 class="w-4 h-4" aria-hidden="true" />
        </UiButton>
      </div>
    </div>
  </UiCard>
</template>
