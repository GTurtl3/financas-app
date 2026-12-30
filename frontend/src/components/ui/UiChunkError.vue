<script setup>
// Falha ao descarregar o código de uma secção (rede ou versão antiga após
// atualização). Recarregar a página é a única repetição fiável de um import().
import UiErrorState from './UiErrorState.vue';
import { useI18n } from '../../i18n/index.js';
const { t } = useI18n();
const reload = () => window.location.reload();
</script>
<template>
  <UiErrorState :message="t('Não foi possível carregar esta secção.')"
    :retry-label="t('Recarregar a página')" @retry="reload" />
</template>
