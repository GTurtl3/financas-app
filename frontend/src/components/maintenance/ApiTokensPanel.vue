<script setup>
// Acessos API por âmbito (agente/scripts): criar, listar, revogar.
// O token em claro só aparece uma vez, logo após criar.
import { onMounted, ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { authService } from '../../services/authService.js';
import { maskSensitiveText } from '../../utils/formatters.js';
import { confirmDanger } from '../../services/confirmDialog.js';
const { t } = useI18n();
const emit = defineEmits(['success', 'error']);
const tokens = ref([]);
const label = ref('');
const scope = ref('read');
const expiresDays = ref(90);
const createdToken = ref('');
const busy = ref(false);

async function load() {
  try { tokens.value = (await authService.apiTokens()).tokens; }
  catch (error) { emit('error', error.message); }
}
async function create() {
  busy.value = true;
  try {
    const created = await authService.createApiToken({
      label: label.value, scope: scope.value,
      expires_days: expiresDays.value ? Number(expiresDays.value) : null
    });
    createdToken.value = created.token;
    label.value = '';
    await load();
  } catch (error) { emit('error', error.message); }
  finally { busy.value = false; }
}
async function copyToken() {
  try { await navigator.clipboard.writeText(createdToken.value); emit('success', t('Token copiado.')); }
  catch { emit('error', t('Não foi possível copiar automaticamente. Copia o token manualmente.')); }
}
async function revoke(token) {
  if (!await confirmDanger(t('Revogar o acesso "{0}"? Quem o usa deixa de conseguir entrar.', [token.label]))) return;
  try { await authService.revokeApiToken(token.id); await load(); }
  catch (error) { emit('error', error.message); }
}
onMounted(load);
</script>

<template>
  <section class="border-t border-line pt-4" aria-labelledby="api-tokens-titulo">
    <h3 id="api-tokens-titulo" class="font-semibold">{{ t('Acessos API (agente e scripts)') }}</h3>
    <p class="text-sm text-muted">{{ t('Cada acesso tem um âmbito: read vê só agregados em /api/v1; write lê dados completos e pode registar sem apagar; admin pode tudo. Para o agente usa read, ou write só se precisar de registar — nunca admin. O token só aparece uma vez.') }}</p>
    <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="create">
      <label class="text-sm">{{ t('Nome') }}
        <input v-model="label" required maxlength="80" class="mt-1 block min-h-11 rounded-lg border border-line bg-surface px-3" :placeholder="t('agente local')" />
      </label>
      <label class="text-sm">{{ t('Âmbito') }}
        <select v-model="scope" class="mt-1 block min-h-11 rounded-lg border border-line bg-surface px-3">
          <option value="read">read</option>
          <option value="write">write</option>
          <option value="admin">admin</option>
        </select>
      </label>
      <label class="text-sm">{{ t('Validade (dias)') }}
        <input v-model="expiresDays" type="number" min="1" max="365" class="mt-1 block min-h-11 w-28 rounded-lg border border-line bg-surface px-3" />
      </label>
      <button type="submit" :disabled="busy" class="min-h-11 rounded-lg bg-accent px-4 font-semibold text-accent-ink disabled:opacity-60">{{ t('Criar acesso') }}</button>
    </form>
    <div v-if="createdToken" class="mt-3 rounded-lg border border-line p-3" role="status">
      <p class="text-sm font-semibold">{{ t('Guarda este token agora — não volta a aparecer:') }}</p>
      <code class="mt-1 block break-all text-sm">{{ maskSensitiveText(createdToken) }}</code>
      <button type="button" class="mt-2 min-h-11 rounded-lg border border-line px-4" @click="copyToken">{{ t('Copiar token') }}</button>
    </div>
    <ul class="mt-3 space-y-2">
      <li v-for="token in tokens" :key="token.id" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
        <span><strong>{{ token.label }}</strong> · {{ token.scope }}<span v-if="token.expires_at"> · {{ t('expira') }} {{ token.expires_at.slice(0, 10) }}</span><span v-if="token.last_used_at"> · {{ t('último uso') }} {{ token.last_used_at.slice(0, 10) }}</span></span>
        <button type="button" class="min-h-11 rounded-lg border border-line px-3" @click="revoke(token)">{{ t('Revogar') }}</button>
      </li>
      <li v-if="!tokens.length" class="text-sm text-muted">{{ t('Sem acessos API.') }}</li>
    </ul>
  </section>
</template>
