import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** Calls `cb` when the element scrolls into view (infinite scroll). */
export function useInfinite(el: Ref<HTMLElement | null>, cb: () => void, margin = '1200px'): void {
  let io: IntersectionObserver | null = null
  onMounted(() => {
    io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && cb(), { rootMargin: margin })
    if (el.value) io.observe(el.value)
  })
  onBeforeUnmount(() => io?.disconnect())
}

/** Number of grid columns for a given container width, like YouTube's breakpoints. */
export function useColumns(min = 300): { cols: Ref<number>; el: Ref<HTMLElement | null> } {
  const el = ref<HTMLElement | null>(null)
  const cols = ref(4)
  let ro: ResizeObserver | null = null
  onMounted(() => {
    ro = new ResizeObserver(() => {
      const w = el.value?.clientWidth ?? 1200
      cols.value = Math.max(1, Math.min(6, Math.floor((w + 16) / (min + 16))))
    })
    if (el.value) ro.observe(el.value)
  })
  onBeforeUnmount(() => ro?.disconnect())
  return { cols, el }
}

export function useAsync<T>(fn: () => Promise<T>) {
  const data = ref<T | null>(null) as Ref<T | null>
  const error = ref<string | null>(null)
  const loading = ref(false)
  async function run(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      data.value = await fn()
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
  }
  return { data, error, loading, run }
}
