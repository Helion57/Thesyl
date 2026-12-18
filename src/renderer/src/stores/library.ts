import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { LocalPlaylist, Subscription, VideoItem } from '@shared/types'
import { api, plain } from '@/lib/api'
import { useUi } from './ui'

export const WATCH_LATER = 'WL'
export const LIKED = 'LL'

export const useLibrary = defineStore('library', () => {
  const subscriptions = ref<Subscription[]>([])
  const playlists = ref<LocalPlaylist[]>([])
  const saved = ref<{ id: string; title: string; thumbnail: string; channel?: string; videoCount?: string }[]>([])
  const progress = ref<Record<string, number>>({})

  const subIds = computed(() => new Set(subscriptions.value.map((s) => s.id)))
  const liked = computed(() => new Set(playlists.value.find((p) => p.id === LIKED)?.videos.map((v) => v.id) ?? []))
  const watchLater = computed(() => new Set(playlists.value.find((p) => p.id === WATCH_LATER)?.videos.map((v) => v.id) ?? []))

  async function load(): Promise<void> {
    const [s, p, sv] = await Promise.all([api.subscriptions(), api.playlists(), api.savedRemotePlaylists()])
    subscriptions.value = s
    playlists.value = p
    saved.value = sv
  }

  async function reloadPlaylists(): Promise<void> {
    playlists.value = await api.playlists()
  }

  function isSubscribed(id?: string): boolean {
    return !!id && subIds.value.has(id)
  }

  async function toggleSubscribe(ch: { id: string; name: string; avatar?: string }): Promise<void> {
    const ui = useUi()
    if (isSubscribed(ch.id)) {
      subscriptions.value = await api.unsubscribe(ch.id)
      ui.toast(`Unsubscribed from ${ch.name}`, {
        label: 'Undo',
        run: () => toggleSubscribe(ch)
      })
    } else {
      subscriptions.value = await api.subscribe(plain(ch))
      ui.toast(`Subscribed to ${ch.name}`)
    }
  }

  async function addTo(id: string, v: VideoItem, quiet = false): Promise<void> {
    await api.addToPlaylist(id, plain(v))
    await reloadPlaylists()
    if (!quiet) {
      const name = playlists.value.find((p) => p.id === id)?.name ?? 'playlist'
      useUi().toast(`Saved to ${name}`)
    }
  }

  async function removeFrom(id: string, videoId: string): Promise<void> {
    await api.removeFromPlaylist(id, videoId)
    await reloadPlaylists()
  }

  async function toggleWatchLater(v: VideoItem): Promise<void> {
    if (watchLater.value.has(v.id)) {
      await removeFrom(WATCH_LATER, v.id)
      useUi().toast('Removed from Watch later')
    } else await addTo(WATCH_LATER, v)
  }

  async function toggleLike(v: VideoItem): Promise<void> {
    if (liked.value.has(v.id)) await removeFrom(LIKED, v.id)
    else {
      await addTo(LIKED, v, true)
      useUi().toast('Added to Liked videos')
    }
  }

  async function toggleSaved(p: { id: string; title: string; thumbnail: string; channel?: string; videoCount?: string }): Promise<void> {
    const on = await api.toggleSavedPlaylist(plain(p))
    saved.value = await api.savedRemotePlaylists()
    useUi().toast(on ? 'Playlist saved to library' : 'Playlist removed from library')
  }

  async function loadProgress(ids: string[]): Promise<void> {
    const missing = ids.filter((id) => !(id in progress.value))
    if (!missing.length) return
    const p = await api.progressFor(missing)
    const next = { ...progress.value }
    for (const id of missing) next[id] = p[id] ?? 0
    progress.value = next
  }

  function setProgress(id: string, frac: number): void {
    progress.value = { ...progress.value, [id]: frac }
  }

  return {
    subscriptions,
    playlists,
    saved,
    progress,
    liked,
    watchLater,
    load,
    reloadPlaylists,
    isSubscribed,
    toggleSubscribe,
    addTo,
    removeFrom,
    toggleWatchLater,
    toggleLike,
    toggleSaved,
    loadProgress,
    setProgress
  }
})
