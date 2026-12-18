import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { DownloadEntry, FeedItem, VideoItem } from '@shared/types'
import { api, onEvent } from '@/lib/api'

export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

export interface MenuItem {
  label: string
  icon?: string
  run: () => void
  danger?: boolean
}

export const useUi = defineStore('ui', () => {
  const guideOpen = ref(window.innerWidth > 1300)
  const drawerOpen = ref(false)
  const toasts = ref<Toast[]>([])
  const saveDialog = ref<VideoItem | null>(null)
  const downloadDialog = ref<VideoItem | null>(null)
  const shortcutsOpen = ref(false)
  const openLinkOpen = ref(false)
  const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const newVideos = ref<FeedItem[]>([])
  const downloads = ref<DownloadEntry[]>([])
  /** The macOS window is full screen. The sidebar and top bar stay available; a
   *  full-screen *video* covers them by itself, so nothing needs hiding. */
  const fullscreen = ref(false)
  const wide = ref(window.innerWidth >= 1300)
  window.addEventListener('resize', () => (wide.value = window.innerWidth >= 1300))
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) drawerOpen.value = false
  })
  /** videos hidden this session by "Not interested" (the main process keeps the lasting record) */
  const hiddenIds = ref<Set<string>>(new Set())
  function hide(id: string, on: boolean): void {
    const next = new Set(hiddenIds.value)
    if (on) next.add(id)
    else next.delete(id)
    hiddenIds.value = next
  }
  let seq = 0

  /** Menu button: pages without a full sidebar slide it in as a drawer. */
  function toggleGuide(routeName: unknown): void {
    if (drawerOpen.value || routeName === 'watch' || routeName === 'shorts' || !wide.value) drawerOpen.value = !drawerOpen.value
    else guideOpen.value = !guideOpen.value
  }

  function toast(text: string, action?: Toast['action'], ms = 4000): void {
    const id = ++seq
    toasts.value.push({ id, text, action })
    setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), ms)
  }

  function openMenu(e: MouseEvent, items: MenuItem[]): void {
    const r = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect()
    menu.value = { x: r ? r.right : e.clientX, y: r ? r.bottom : e.clientY, items }
  }

  async function loadDownloads(): Promise<void> {
    downloads.value = await api.downloads()
  }

  onEvent('downloads:changed', (d) => (downloads.value = d))
  onEvent('subscriptions:new', (items) => {
    const ids = new Set(newVideos.value.map((v) => v.id))
    newVideos.value = [...items.filter((i) => !ids.has(i.id)), ...newVideos.value].slice(0, 50)
  })
  window.opentube.onFullscreen((on) => (fullscreen.value = on))

  return {
    guideOpen,
    drawerOpen,
    toasts,
    saveDialog,
    downloadDialog,
    shortcutsOpen,
    openLinkOpen,
    menu,
    newVideos,
    downloads,
    fullscreen,
    wide,
    hiddenIds,
    hide,
    toggleGuide,
    toast,
    openMenu,
    loadDownloads
  }
})
