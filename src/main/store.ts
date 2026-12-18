// Local data, kept in one JSON file in ~/Library/Application Support/Opentube.
// Writes are debounced and atomic (write to a temp file, then rename).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_SETTINGS,
  type DownloadEntry,
  type HistoryEntry,
  type LocalPlaylist,
  type Settings,
  type Subscription,
  type VideoItem
} from '@shared/types'
import { log } from './log'

export interface SavedPlaylist {
  id: string
  title: string
  thumbnail: string
  channel?: string
  videoCount?: string
}

export interface Data {
  version: number
  settings: Settings
  subscriptions: Subscription[]
  history: HistoryEntry[]
  playlists: LocalPlaylist[]
  savedPlaylists: SavedPlaylist[]
  searchHistory: string[]
  /** related videos seen on watch pages; feeds local recommendations */
  recPool: { video: VideoItem; fromId: string; at: number }[]
  downloads: DownloadEntry[]
  /** cached subscription feed */
  feedCache: { items: VideoItem[]; updatedAt: number; seenIds: string[] }
  /** last Home feed, painted instantly on launch */
  homeCache: { items: VideoItem[]; at: number }
  /** explicit "not interested" / "show less" signals for the local recommender */
  feedback: { videos: Record<string, number>; lessChannels: Record<string, { name: string; at: number }>; badTitles: string[] }
  /** results of searches the recommender ran for your top interests */
  interestPool: { video: VideoItem; query: string; at: number }[]
  interestRuns: Record<string, number>
}

export const WATCH_LATER = 'WL'
export const LIKED = 'LL'

function emptyData(): Data {
  const now = Date.now()
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    subscriptions: [],
    history: [],
    playlists: [
      { id: WATCH_LATER, name: 'Watch later', createdAt: now, updatedAt: now, videos: [] },
      { id: LIKED, name: 'Liked videos', createdAt: now, updatedAt: now, videos: [] }
    ],
    savedPlaylists: [],
    searchHistory: [],
    recPool: [],
    downloads: [],
    feedCache: { items: [], updatedAt: 0, seenIds: [] },
    homeCache: { items: [], at: 0 },
    feedback: { videos: {}, lessChannels: {}, badTitles: [] },
    interestPool: [],
    interestRuns: {}
  }
}

const MAX_HISTORY = 20000
const MAX_REC_POOL = 1200

class Store {
  data: Data = emptyData()
  private file = ''
  private timer: NodeJS.Timeout | null = null

  load(dir: string): void {
    this.file = join(dir, 'opentube-data.json')
    mkdirSync(dir, { recursive: true })
    if (!existsSync(this.file)) {
      this.saveNow()
      return
    }
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Data>
      const base = emptyData()
      this.data = {
        ...base,
        ...raw,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(raw.settings ?? {}),
          sponsorCategories: { ...DEFAULT_SETTINGS.sponsorCategories, ...(raw.settings?.sponsorCategories ?? {}) }
        },
        feedCache: { ...base.feedCache, ...(raw.feedCache ?? {}) },
        homeCache: { ...base.homeCache, ...(raw.homeCache ?? {}) },
        feedback: { ...base.feedback, ...(raw.feedback ?? {}) }
      }
      for (const special of base.playlists) {
        if (!this.data.playlists.some((p) => p.id === special.id)) this.data.playlists.unshift(special)
      }
      // downloads that were running when the app quit
      for (const d of this.data.downloads) {
        if (d.status === 'downloading' || d.status === 'queued') d.status = 'error'
        if (d.status === 'error' && !d.error) d.error = 'Interrupted. Retry to resume.'
      }
    } catch (e) {
      log.error('data file is unreadable; keeping a backup and starting fresh', e)
      try {
        copyFileSync(this.file, `${this.file}.broken-${Date.now()}`)
      } catch {
        /* ignore */
      }
      this.data = emptyData()
    }
  }

  save(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.saveNow()
    }, 400)
  }

  saveNow(): void {
    if (!this.file) return
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const tmp = `${this.file}.tmp`
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(tmp, JSON.stringify(this.data))
    renameSync(tmp, this.file)
  }

  // ---- settings ----
  setSettings(patch: Partial<Settings>): Settings {
    this.data.settings = { ...this.data.settings, ...patch }
    this.save()
    return this.data.settings
  }

  // ---- subscriptions ----
  subscribe(ch: { id: string; name: string; avatar?: string }): Subscription[] {
    const existing = this.data.subscriptions.find((s) => s.id === ch.id)
    if (existing) {
      existing.name = ch.name || existing.name
      existing.avatar = ch.avatar || existing.avatar
    } else {
      this.data.subscriptions.push({ id: ch.id, name: ch.name, avatar: ch.avatar, addedAt: Date.now() })
    }
    this.data.subscriptions.sort((a, b) => a.name.localeCompare(b.name))
    this.save()
    return this.data.subscriptions
  }

  unsubscribe(id: string): Subscription[] {
    this.data.subscriptions = this.data.subscriptions.filter((s) => s.id !== id)
    this.data.feedCache.items = this.data.feedCache.items.filter((v) => v.channel?.id !== id)
    this.save()
    return this.data.subscriptions
  }

  // ---- history ----
  addHistory(video: VideoItem, progressSec: number): void {
    if (this.data.settings.historyPaused) return
    const h = this.data.history
    const i = h.findIndex((e) => e.video.id === video.id)
    if (i >= 0) h.splice(i, 1)
    h.unshift({ video: slimVideo(video), watchedAt: Date.now(), progressSec })
    if (h.length > MAX_HISTORY) h.length = MAX_HISTORY
    this.save()
  }

  progressFor(ids: string[]): Record<string, number> {
    const want = new Set(ids)
    const out: Record<string, number> = {}
    for (const e of this.data.history) {
      if (!want.has(e.video.id)) continue
      const d = e.video.durationSec
      if (d && d > 0) out[e.video.id] = Math.min(1, e.progressSec / d)
      else if (e.progressSec > 0) out[e.video.id] = 0.05
    }
    return out
  }

  // ---- playlists ----
  createPlaylist(name: string, description?: string): LocalPlaylist {
    const now = Date.now()
    const p: LocalPlaylist = { id: `local-${randomUUID()}`, name, description, createdAt: now, updatedAt: now, videos: [] }
    this.data.playlists.push(p)
    this.save()
    return p
  }

  playlist(id: string): LocalPlaylist {
    const p = this.data.playlists.find((x) => x.id === id)
    if (!p) throw new Error('Playlist not found')
    return p
  }

  addToPlaylist(id: string, video: VideoItem): void {
    const p = this.playlist(id)
    if (p.videos.some((v) => v.id === video.id)) return
    if (id === WATCH_LATER || id === LIKED) p.videos.unshift(slimVideo(video))
    else p.videos.push(slimVideo(video))
    p.updatedAt = Date.now()
    this.save()
  }

  removeFromPlaylist(id: string, videoId: string): void {
    const p = this.playlist(id)
    p.videos = p.videos.filter((v) => v.id !== videoId)
    p.updatedAt = Date.now()
    this.save()
  }

  // ---- recommendations ----
  rememberRelated(fromId: string, items: VideoItem[]): void {
    const pool = this.data.recPool.filter((r) => r.fromId !== fromId)
    const now = Date.now()
    for (const v of items.slice(0, 16)) {
      if (v.isLive || v.isShort) continue
      pool.unshift({ video: slimVideo(v), fromId, at: now })
    }
    this.data.recPool = pool.slice(0, MAX_REC_POOL)
    this.save()
  }

  addSearch(q: string): void {
    if (!this.data.settings.searchHistory) return
    const list = this.data.searchHistory.filter((s) => s.toLowerCase() !== q.toLowerCase())
    list.unshift(q)
    this.data.searchHistory = list.slice(0, 50)
    this.save()
  }
}

/** Drop fields we don't need to keep on disk. */
export function slimVideo(v: VideoItem): VideoItem {
  return {
    type: 'video',
    id: v.id,
    title: v.title,
    thumbnail: v.thumbnail,
    duration: v.duration,
    durationSec: v.durationSec,
    views: v.views,
    published: v.published,
    publishedAt: v.publishedAt,
    channel: v.channel ? { id: v.channel.id, name: v.channel.name, avatar: v.channel.avatar } : undefined,
    isShort: v.isShort,
    isLive: v.isLive
  }
}

export const store = new Store()
