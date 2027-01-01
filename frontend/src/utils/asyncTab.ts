// Separador carregado a pedido: o código só é descarregado quando é aberto.
import { defineAsyncComponent, h, type Component } from 'vue';
import UiLoadingState from '../components/ui/UiLoadingState.vue';
import UiChunkError from '../components/ui/UiChunkError.vue';
import { useI18n } from '../i18n/index.js';

const Loading: Component = {
  setup() {
    const { t } = useI18n();
    return () => h(UiLoadingState, { label: t('A carregar…') });
  }
};

export function asyncTab(loader: () => Promise<Component>): Component {
  // delay: cargas rápidas não chegam a mostrar o esqueleto.
  return defineAsyncComponent({ loader, loadingComponent: Loading, errorComponent: UiChunkError, delay: 200 });
}
