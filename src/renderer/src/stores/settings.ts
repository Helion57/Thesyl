import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import { api, plain } from '@/lib/api'

export const useSettings = defineStore('settings', () => {
  const s = ref<Settings>({ ...DEFAULT_SETTINGS })
  const loaded = ref(false)
  const systemDark = ref(window.matchMedia('(prefers-color-scheme: dark)').matches)
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => (systemDark.value = e.matches))

  const theme = computed(() => (s.value.theme === 'system' ? (systemDark.value ? 'dark' : 'light') : s.value.theme))

  watch(
    theme,
    (t) => {
      document.documentElement.classList.toggle('theme-dark', t === 'dark')
      document.documentElement.classList.toggle('theme-light', t === 'light')
    },
    { immediate: true }
  )

  async function load(): Promise<void> {
    s.value = await api.getSettings()
    loaded.value = true
  }

  async function update(patch: Partial<Settings>): Promise<void> {
    s.value = { ...s.value, ...patch }
    s.value = await api.setSettings(plain(patch))
  }

  return { s, loaded, theme, load, update }
})
