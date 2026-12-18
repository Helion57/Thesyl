// What is playing, the play queue, and where the player is shown (watch page or mini player).
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { DownloadEntry, FeedItem, VideoDetails, VideoItem } from '@shared/types'
import { api, plain } from '@/lib/api'
import { router } from '@/router'
import { seedFor } from '@/lib/seed'
import { useSettings } from './settings'

export interface Queue {
  title: string
  playlistId?: string
  local?: boolean
  items: VideoItem[]
  index: number
}

export const usePlayer = defineStore('player', () => {
  const videoId = ref<string | null>(null)
  const details = shallowRef<VideoDetails | null>(null)
  const detailsError = ref<string | null>(null)
  const loadingDetails = ref(false)
  const startAt = ref(0)
  const localFile = ref<DownloadEntry | null>(null)
  const queue = ref<Queue | null>(null)
  const loop = ref(false)
  const shuffle = ref(false)
  const autoplayCancelled = ref(false)

  // Reported by the Player component
  const playing = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const closed = ref(true)
  const watchSlot = ref(false)
  const seekReq = ref<{ t: number; n: number } | null>(null)
  const captionsOn = ref(false)
  const audioOnly = ref(false)
  let seekN = 0
  function seekTo(t: number): void {
    seekReq.value = { t, n: ++seekN }
  }

  const onWatchPage = computed(() => router.currentRoute.value.name === 'watch')
  const mini = computed(() => !closed.value && !!videoId.value && !watchSlot.value)

  const summary = computed<VideoItem | null>(() => {
    const d = details.value
    if (!d) {
      const q = queue.value?.items[queue.value.index]
      return (q && q.id === videoId.value ? q : null) ?? seedFor(videoId.value) ?? q ?? null
    }
    return {
      type: 'video',
      id: d.id,
      title: d.title,
      thumbnail: `https://i.ytimg.com/vi/${d.id}/hqdefault.jpg`,
      durationSec: d.durationSec || undefined,
      duration: undefined,
      views: d.viewsText,
      published: d.published,
      channel: { id: d.channel.id, name: d.channel.name, avatar: d.channel.avatar }
    }
  })

  let reqSeq = 0
  async function load(id: string, t = 0, opts: { local?: DownloadEntry | null } = {}): Promise<void> {
    closed.value = false
    if (videoId.value === id && !opts.local === !localFile.value) {
      if (t) startAt.value = t
      return
    }
    const seq = ++reqSeq
    videoId.value = id
    startAt.value = t
    localFile.value = opts.local ?? null
    details.value = null
    detailsError.value = null
    autoplayCancelled.value = false
    currentTime.value = 0
    duration.value = 0
    if (queue.value && queue.value.items[queue.value.index]?.id !== id) {
      const i = queue.value.items.findIndex((v) => v.id === id)
      if (i >= 0) queue.value.index = i
      else queue.value = null
    }
    loadingDetails.value = true
    try {
      let d: VideoDetails
      try {
        d = await api.video(id)
      } catch {
        // one quiet retry: transient parser/session hiccups usually clear up
        await new Promise((r) => setTimeout(r, 700))
        if (seq !== reqSeq) return
        d = await api.video(id)
      }
      if (seq !== reqSeq) return
      details.value = d
      const related = d.related.filter((r): r is VideoItem => r.type === 'video')
      api.rememberRelated(id, plain(related))
    } catch (e) {
      if (seq !== reqSeq) return
      detailsError.value = e instanceof Error ? e.message : String(e)
    } finally {
      if (seq === reqSeq) loadingDetails.value = false
    }
  }

  function retryDetails(): void {
    const id = videoId.value
    if (!id) return
    const seq = ++reqSeq
    detailsError.value = null
    loadingDetails.value = true
    api
      .video(id)
      .then((d) => {
        if (seq !== reqSeq) return
        details.value = d
        api.rememberRelated(id, plain(d.related.filter((r): r is VideoItem => r.type === 'video')))
      })
      .catch((e) => {
        if (seq === reqSeq) detailsError.value = e instanceof Error ? e.message : String(e)
      })
      .finally(() => {
        if (seq === reqSeq) loadingDetails.value = false
      })
  }

  function playQueue(q: Omit<Queue, 'index'>, index = 0): void {
    if (!q.items.length) return
    let items = [...q.items]
    if (shuffle.value) {
      const first = items.splice(index, 1)[0]
      items.sort(() => Math.random() - 0.5)
      items = [first, ...items]
      index = 0
    }
    queue.value = { ...q, items, index }
    const v = items[index]
    router.push({ name: 'watch', query: { v: v.id, ...(q.playlistId ? { list: q.playlistId } : {}) } })
  }

  function addToQueue(v: VideoItem): void {
    if (!queue.value) {
      const cur = summary.value
      queue.value = { title: 'Queue', items: cur ? [cur, v] : [v], index: 0 }
    } else if (!queue.value.items.some((x) => x.id === v.id)) {
      queue.value.items.push(v)
    }
  }

  function removeFromQueue(i: number): void {
    if (!queue.value) return
    queue.value.items.splice(i, 1)
    if (i < queue.value.index) queue.value.index--
    if (!queue.value.items.length) queue.value = null
  }

  function nextVideo(): VideoItem | null {
    const q = queue.value
    if (q) {
      if (q.index < q.items.length - 1) return q.items[q.index + 1]
      if (loop.value) return q.items[0]
      return null
    }
    const settings = useSettings()
    if (!settings.s.autoplay || autoplayCancelled.value) return null
    const related = (details.value?.related ?? []).filter((r: FeedItem): r is VideoItem => r.type === 'video' && !r.isLive && !r.isShort)
    return related[0] ?? null
  }

  function prevVideo(): VideoItem | null {
    const q = queue.value
    if (q && q.index > 0) return q.items[q.index - 1]
    return null
  }

  function goTo(v: VideoItem | null): void {
    if (!v) return
    const q = queue.value
    if (q) {
      const i = q.items.findIndex((x) => x.id === v.id)
      if (i >= 0) q.index = i
    }
    const query: Record<string, string> = { v: v.id }
    if (q?.playlistId) query.list = q.playlistId
    if (onWatchPage.value) router.push({ name: 'watch', query })
    else load(v.id)
  }

  function close(): void {
    closed.value = true
    videoId.value = null
    details.value = null
    queue.value = null
    playing.value = false
    localFile.value = null
  }

  return {
    videoId,
    details,
    detailsError,
    loadingDetails,
    startAt,
    localFile,
    queue,
    loop,
    shuffle,
    autoplayCancelled,
    playing,
    currentTime,
    duration,
    closed,
    watchSlot,
    seekReq,
    seekTo,
    captionsOn,
    audioOnly,
    mini,
    onWatchPage,
    summary,
    load,
    retryDetails,
    playQueue,
    addToQueue,
    removeFromQueue,
    nextVideo,
    prevVideo,
    goTo,
    close
  }
})
