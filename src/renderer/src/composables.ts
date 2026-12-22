import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue'

/**
 * Calls `cb` when the element comes near the bottom of the page (infinite scroll). Pass `busy` so it
 * asks again when a load finishes and the element is still near: the observer alone fires only once.
 */
export function useInfinite(el: Ref<HTMLElement | null>, cb: () => void, margin = '1200px', busy?: () => boolean): void {
  let io: IntersectionObserver | null = null
  const observe = (): void => {
    io?.disconnect()
    if (!el.value) return
    // The margin only reaches ahead if the scrolling box itself is the observer's root.
    io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && cb(), {
      root: el.value.closest('#main-scroll'),
      rootMargin: margin
    })
    io.observe(el.value)
  }
  onMounted(observe)
  // A fresh observer reports where the element is now.
  if (busy) watch(busy, (b) => !b && observe(), { flush: 'post' })
  onActivated(observe)
  onDeactivated(() => io?.disconnect())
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
      // A page kept alive off screen measures 0; dropping to one column there would lose your place.
      if (!w) return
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
