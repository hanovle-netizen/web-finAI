import { onMounted, onUnmounted, ref, type Ref } from 'vue';

const measure = (): number => Math.min(window.innerWidth, 480) - 32;

/** Ширина графика: колонка приложения без полей. */
export function useChartWidth(): Ref<number> {
  const width = ref(measure());
  const update = () => (width.value = measure());
  onMounted(() => window.addEventListener('resize', update));
  onUnmounted(() => window.removeEventListener('resize', update));
  return width;
}
