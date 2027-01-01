// Número animado (KPI) sem dependências: rAF + ease-out, salta para o
// valor final com prefers-reduced-motion. Só para 2-3 KPIs principais,
// nunca em células de tabela/listas (docs/design-system.pt.md).
import { onBeforeUnmount, ref, watch, type Ref } from 'vue';

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function useAnimatedNumber(target: Ref<number>, duration = 420): Ref<number> {
  const shown = ref(Number(target.value) || 0);
  let frame: number | null = null;
  function stop() { if (frame) cancelAnimationFrame(frame); frame = null; }
  watch(target, (next) => {
    const to = Number(next) || 0;
    stop();
    if (reducedMotion() || duration <= 0) { shown.value = to; return; }
    const from = shown.value;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      shown.value = from + (to - from) * (1 - (1 - p) ** 3);
      frame = p < 1 ? requestAnimationFrame(tick) : null;
    };
    frame = requestAnimationFrame(tick);
  });
  onBeforeUnmount(stop);
  return shown;
}
