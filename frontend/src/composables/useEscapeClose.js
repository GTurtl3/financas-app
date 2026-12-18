// Imports
import { onMounted, onUnmounted } from 'vue';

// Main Logic
// Fecha um modal com a tecla Escape enquanto estiver aberto (acessibilidade).
export function useEscapeClose(isOpen, onClose) {
  function handleKeydown(event) {
    if (event.key === 'Escape' && isOpen()) {
      onClose();
    }
  }

  onMounted(() => window.addEventListener('keydown', handleKeydown));
  onUnmounted(() => window.removeEventListener('keydown', handleKeydown));
}
