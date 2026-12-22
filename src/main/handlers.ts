// Implements every API call the UI can make (see src/shared/api.ts).
import { app, BrowserWindow, clipboard, dialog, shell } from 'electron'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { OpentubeApi, OpentubeEvents } from '@shared/api'
import type { DownloadEntry, FeedItem, HealthResult, StreamSource, VideoDetails, VideoItem } from '@shared/types'
import { noteImpressions, seenPenalty, topInterests } from './recs'
import { createHomeFeed } from './feed'
import * as Y from './youtube/api'
import { BUILTIN_SOURCES, configureStreams, onlySource, resolveStream } from './youtube/streams'
import { configureClient, resetClient, yt } from './youtube/client'
import { mintPoToken, resetPoToken } from './youtube/potoken'
import { startLiveChat, stopLiveChat } from './youtube/livechat'
import { branding, dislikes, sponsorSegments } from './services/external'
import {
  cancelDownload,
  configureTools,
  getFfmpeg,
  getYtdlp,
  startDownload,
  updateYtdlp,
  ytdlpVersion
} from './services/ytdlp'
import { store, slimVideo } from './store'
import { backupJson, importFile } from './importer'
import { applyProxy } from './proxy'
import { log } from './log'

type Emit = <K extends keyof OpentubeEvents>(event: K, payload: OpentubeEvents[K]) => void

export function defaultDownloadDir(): string {
  return join(app.getPath('downloads'), 'Thesyl')
}

function downloadDir(): string {
  return store.data.settings.downloadDir || defaultDownloadDir()
}

function isBlocked(v: VideoItem): boolean {
  const s = store.data.settings
  if (v.channel && s.blockedChannels.some((b) => b.id === v.channel!.id)) return true
  if (s.blockedKeywords.length) {
    const t = v.title.toLowerCase()
    if (s.blockedKeywords.some((k) => k && t.includes(k.toLowerCase()))) return true
  }
  return false
}

export function createHandlers(emit: Emit): OpentubeApi {
  const emitDownloads = (): void => emit('downloads:changed', store.data.downloads)

  // ---- caches: details and streams are reused for a while, and concurrent asks share one request
  const DETAILS_TTL = 10 * 60_000
  const STREAM_TTL = 25 * 60_000
  const details = new Map<string, { at: number; p: Promise<VideoDetails> }>()
  const streams = new Map<string, { at: number; p: Promise<StreamSource> }>()
  const trim = (m: Map<string, unknown>, n: number): void => {
    while (m.size > n) m.delete(m.keys().next().value!)
  }
  const cachedVideo = (id: string): Promise<VideoDetails> => {
    const hit = details.get(id)
    if (hit && Date.now() - hit.at < DETAILS_TTL) return hit.p
    const p = Y.video(id)
    details.set(id, { at: Date.now(), p })
    p.then((d) => d.isLive && details.delete(id)).catch(() => details.delete(id))
    trim(details, 60)
    return p
  }
  const sleepMs = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  // Previews may only use the two cheapest sources: a failed preview must never fan out into
  // seven client calls (that is what makes YouTube ask "are you a bot?").
  const PREVIEW_AVOID = ['ANDROID_VR', 'MWEB', 'WEB_EMBEDDED', 'IOS', 'ytdlp', 'invidious']
  /** "Sign in to confirm you're not a bot" comes and goes per request: start a fresh session and ask once more. */
  const resolveWithRetry = async (id: string, opts: { audioOnly?: boolean; avoid?: string[] }): Promise<StreamSource> => {
    try {
      return await resolveStream(id, opts)
    } catch (e) {
      if (!/not a bot/i.test(String((e as Error)?.message))) throw e
      log.warn(`stream ${id}: bot check on every source, retrying once with a fresh session`)
      resetClient()
      resetPoToken()
      await sleepMs(2000)
      return resolveStream(id, opts)
    }
  }
  const cachedStream = (id: string, opts: { audioOnly?: boolean; avoid?: string[]; preview?: boolean }): Promise<StreamSource> => {
    // Only the plain request is cached; retries after a failure (avoid list) always go to the network.
    if (opts.avoid?.length) return resolveWithRetry(id, opts)
    const key = `${id}:${opts.audioOnly ? 'a' : 'v'}`
    const hit = streams.get(key)
    if (hit && Date.now() - hit.at < STREAM_TTL) return hit.p
    if (opts.preview) {
      const key2 = `${key}:p`
      const hit2 = streams.get(key2)
      if (hit2 && Date.now() - hit2.at < STREAM_TTL) return hit2.p
      const p = resolveStream(id, { audioOnly: opts.audioOnly, avoid: PREVIEW_AVOID, remember: false })
      streams.set(key2, { at: Date.now(), p })
      p.catch(() => streams.delete(key2))
      trim(streams, 40)
      return p
    }
    const p = resolveWithRetry(id, opts)
    streams.set(key, { at: Date.now(), p })
    p.catch(() => streams.delete(key))
    trim(streams, 40)
    return p
  }
  /** A stream that failed to play must not be handed out again. */
  const forgetStream = (id: string): void => {
    streams.delete(`${id}:v`)
    streams.delete(`${id}:a`)
    streams.delete(`${id}:v:p`)
    streams.delete(`${id}:a:p`)
  }

  // ---- recommendations
  let subsRefresh: Promise<unknown> | null = null
  const homeFeed = createHomeFeed({
    related: async (id) => (await cachedVideo(id)).related.filter((i): i is VideoItem => i.type === 'video'),
    search: async (q, recentOnly) =>
      (await Y.search(q, { type: 'video', ...(recentOnly ? { uploadDate: 'month' as const } : {}) })).items.filter((i): i is VideoItem => i.type === 'video'),
    refreshSubscriptions: async () => {
      if (!store.data.subscriptions.length) return
      subsRefresh ??= h.subscriptionFeed(false).finally(() => (subsRefresh = null))
      await subsRefresh
    },
    isBlocked
  })
  /** Topic chips: things you haven't been shown yet come first, in a slightly different order each time. */
  const freshOrder = (items: FeedItem[]): FeedItem[] => {
    const now = Date.now()
    const out = items
      .map((i, n) => ({ i, k: seenPenalty(store.data.impressions, i.id, now) * (1 - n / (items.length * 2)) + Math.random() * 0.3 }))
      .sort((a, b) => b.k - a.k)
      .map((x) => x.i)
    noteImpressions(store.data.impressions, out.slice(0, 12).map((i) => i.id), now)
    store.save()
    return out
  }

  const h: OpentubeApi = {
    // ---- YouTube ----
    search: (q, f) => Y.search(q, f),
    suggestions: (q) => Y.suggestions(q),
    video: (id) => cachedVideo(id),
    stream: (id, opts) => {
      if (opts.avoid?.length) forgetStream(id)
      return cachedStream(id, opts)
    },
    captions: (vid, tid) => Y.captions(vid, tid),
    comments: (id, sort) => Y.comments(id, sort),
    commentReplies: (t) => Y.commentReplies(t),
    continuation: (t) => Y.continuation(t),
    commentsContinuation: (t) => Y.commentsContinuation(t),
    channel: (id) => Y.channel(id),
    channelTab: (id, tab, sort) => Y.channelTab(id, tab, sort),
    channelSearch: (id, q) => Y.channelSearch(id, q),
    playlist: (id) => Y.playlist(id),
    playlistContinuation: (t) => Y.playlistContinuation(t),
    resolveUrl: (u) => Y.resolveUrl(u),
    explore: async (c) => {
      const page = await Y.explore(c)
      return { ...page, items: freshOrder(page.items) }
    },
    home: () => Y.home(),
    shortsInfo: (id) => cachedVideo(id),

    subscriptionFeed: async (force) => {
      const cache = store.data.feedCache
      const fresh = Date.now() - cache.updatedAt < 10 * 60 * 1000
      if (!force && fresh && cache.items.length) return { items: cache.items, errors: [], updatedAt: cache.updatedAt }
      const subs = store.data.subscriptions
      const { items, errors } = await Y.subscriptionFeed(subs, !!force)
      const filtered = items.filter((v) => !isBlocked(v)).slice(0, 600)
      cache.items = filtered.map(slimVideo)
      cache.updatedAt = Date.now()
      store.save()
      return { items: cache.items, errors, updatedAt: cache.updatedAt }
    },

    homeFeed: (reset) => homeFeed(reset),
    prefetch: async (id, opts) => {
      // Cheap and polite: details always, the stream only when asked, one at a time.
      await cachedVideo(id).catch(() => undefined)
      if (opts?.stream) await cachedStream(id, {}).catch(() => undefined)
    },
    feedback: async (kind, video, undo) => {
      const fb = store.data.feedback
      if (kind === 'notInterested') {
        if (undo) {
          delete fb.videos[video.id]
          fb.badTitles = fb.badTitles.filter((t) => t !== video.title)
        } else {
          fb.videos[video.id] = Date.now()
          fb.badTitles = [video.title, ...fb.badTitles].slice(0, 200)
        }
      } else if (video.channel?.id) {
        if (undo) delete fb.lessChannels[video.channel.id]
        else fb.lessChannels[video.channel.id] = { name: video.channel.name, at: Date.now() }
      }
      store.save()
    },
    interests: async () => ({
      topics: topInterests(store.data, 10),
      lessChannels: Object.entries(store.data.feedback.lessChannels).map(([id, c]) => ({ id, name: c.name })),
      hidden: Object.keys(store.data.feedback.videos).length
    }),
    resetRecommendations: async () => {
      store.data.feedback = { videos: {}, lessChannels: {}, badTitles: [] }
      store.data.interestPool = []
      store.data.impressions = {}
      store.save()
    },

    health: async () => {
      const results: HealthResult[] = []
      const check = async (name: string, fn: () => Promise<string>): Promise<void> => {
        const t = Date.now()
        try {
          results.push({ name, ok: true, detail: await fn(), ms: Date.now() - t })
        } catch (e) {
          results.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e), ms: Date.now() - t })
        }
      }
      const TEST = 'jNQXAC9IVRw'
      await check('YouTube session', async () => {
        resetClient()
        const y = await yt()
        return `player ${y.session.player?.player_id ?? 'unknown'}`
      })
      await check('Search', async () => `${(await Y.search('music')).items.length} results`)
      await check('Video details', async () => (await Y.video(TEST)).title)
      await check('Comments', async () => `${(await Y.comments(TEST, 'top')).items.length} comments`)
      await check('PO token', async () => {
        resetPoToken()
        const tok = await mintPoToken(await yt(), TEST)
        return `${tok.length} chars`
      })
      for (const c of BUILTIN_SOURCES) {
        await check(`Playback (${c})`, async () => {
          const s = await resolveStream(TEST, { avoid: onlySource(c), remember: false })
          return s.kind
        })
      }
      await check('Subscriptions (RSS)', async () => {
        const r = await Y.subscriptionFeed([{ id: 'UC4QobU6STFB0P71PMvOGN5A', name: 'jawed' }], true)
        if (r.errors.length || !r.items.length) throw new Error('feed empty')
        return `${r.items.length} videos`
      })
      await check('SponsorBlock', async () => `${(await sponsorSegments('dQw4w9WgXcQ', ['sponsor', 'intro', 'outro', 'filler', 'music_offtopic'])).length} segments`)
      await check('Return YouTube Dislike', async () => {
        const d = await dislikes(TEST)
        if (!d) throw new Error('no data')
        return `${d.dislikes} dislikes`
      })
      await check('yt-dlp', async () => {
        const v = await ytdlpVersion()
        if (!v) throw new Error('not installed')
        return v
      })
      await check('ffmpeg', async () => {
        const f = getFfmpeg()
        if (!f) throw new Error('not installed (downloads limited to 720p)')
        return f
      })
      log.info('health', results)
      return results
    },

    liveChatStart: (id) => startLiveChat(id, (msgs) => emit('livechat:messages', msgs)),
    liveChatStop: async () => stopLiveChat(),

    // ---- services ----
    sponsorSegments: (id, cats) => sponsorSegments(id, cats),
    dislikes: (id) => dislikes(id),
    branding: (id) => branding(id),

    // ---- settings ----
    getSettings: async () => store.data.settings,
    setSettings: async (patch) => {
      const before = store.data.settings
      const s = store.setSettings(patch)
      if (patch.proxy !== undefined && patch.proxy !== before.proxy) {
        await applyProxy(s.proxy)
        configureTools({ proxy: s.proxy })
      }
      if (patch.language || patch.region) configureClient({ lang: s.language, location: s.region })
      if (patch.persistSession !== undefined) configureClient({ persist: s.persistSession })
      if (patch.invidiousInstance !== undefined || patch.preferredClient !== undefined) {
        configureStreams({ invidious: s.invidiousInstance, preferred: s.preferredClient })
      }
      return s
    },

    // ---- subscriptions ----
    subscriptions: async () => store.data.subscriptions,
    subscribe: async (ch) => {
      const r = store.subscribe(ch)
      store.data.feedCache.updatedAt = 0
      return r
    },
    unsubscribe: async (id) => store.unsubscribe(id),

    // ---- history ----
    history: async () => store.data.history,
    addHistory: async (v, p) => store.addHistory(v, p),
    removeHistory: async (id) => {
      store.data.history = store.data.history.filter((e) => e.video.id !== id)
      store.save()
    },
    clearHistory: async () => {
      store.data.history = []
      store.data.recPool = []
      store.data.impressions = {}
      store.save()
    },
    progressFor: async (ids) => store.progressFor(ids),

    // ---- playlists ----
    playlists: async () => store.data.playlists,
    createPlaylist: async (name, d) => store.createPlaylist(name, d),
    renamePlaylist: async (id, name, d) => {
      const p = store.playlist(id)
      p.name = name
      p.description = d
      p.updatedAt = Date.now()
      store.save()
    },
    deletePlaylist: async (id) => {
      if (id === 'WL' || id === 'LL') throw new Error('This playlist cannot be deleted')
      store.data.playlists = store.data.playlists.filter((p) => p.id !== id)
      store.save()
    },
    addToPlaylist: async (id, v) => store.addToPlaylist(id, v),
    removeFromPlaylist: async (id, vid) => store.removeFromPlaylist(id, vid),
    movePlaylistItem: async (id, from, to) => {
      const p = store.playlist(id)
      const [item] = p.videos.splice(from, 1)
      if (item) p.videos.splice(to, 0, item)
      p.updatedAt = Date.now()
      store.save()
    },
    savedRemotePlaylists: async () => store.data.savedPlaylists,
    toggleSavedPlaylist: async (p) => {
      const i = store.data.savedPlaylists.findIndex((x) => x.id === p.id)
      if (i >= 0) store.data.savedPlaylists.splice(i, 1)
      else store.data.savedPlaylists.unshift(p)
      store.save()
      return i < 0
    },

    searchHistory: async () => store.data.searchHistory,
    addSearchHistory: async (q) => store.addSearch(q),
    clearSearchHistory: async () => {
      store.data.searchHistory = []
      store.save()
    },
    rememberRelated: async (from, items) => {
      if (!store.data.settings.historyPaused) store.rememberRelated(from, items)
    },

    // ---- import / export ----
    importFile: async () => {
      const win = BrowserWindow.getFocusedWindow()
      const r = await dialog.showOpenDialog(win!, {
        title: 'Import subscriptions, history or playlists',
        message: 'YouTube Takeout (.csv/.json), FreeTube (.db), NewPipe (.json), Invidious (.json), OPML, or a Thesyl backup',
        properties: ['openFile'],
        filters: [{ name: 'Supported files', extensions: ['json', 'csv', 'db', 'opml', 'xml', 'txt'] }]
      })
      if (r.canceled || !r.filePaths[0]) return null
      return importFile(r.filePaths[0])
    },
    exportBackup: async () => {
      const win = BrowserWindow.getFocusedWindow()
      const r = await dialog.showSaveDialog(win!, {
        title: 'Export Thesyl backup',
        defaultPath: join(app.getPath('documents'), `thesyl-backup-${new Date().toISOString().slice(0, 10)}.json`)
      })
      if (r.canceled || !r.filePath) return null
      writeFileSync(r.filePath, backupJson())
      return r.filePath
    },
    resetAll: async () => {
      const dir = app.getPath('userData')
      store.data.subscriptions = []
      store.data.history = []
      store.data.playlists = store.data.playlists.filter((p) => p.id === 'WL' || p.id === 'LL')
      for (const p of store.data.playlists) p.videos = []
      store.data.savedPlaylists = []
      store.data.searchHistory = []
      store.data.recPool = []
      store.data.interestPool = []
      store.data.impressions = {}
      store.data.feedCache = { items: [], updatedAt: 0, seenIds: [] }
      store.saveNow()
      rmSync(join(dir, 'yt-cache'), { recursive: true, force: true })
    },

    // ---- downloads ----
    downloads: async () => store.data.downloads,
    download: async (video, format, quality) => {
      const entry: DownloadEntry = {
        id: randomUUID(),
        video: slimVideo(video),
        format,
        quality,
        status: 'downloading',
        progress: 0,
        createdAt: Date.now()
      }
      store.data.downloads.unshift(entry)
      store.save()
      emitDownloads()
      let lastEmit = 0
      startDownload({
        id: entry.id,
        videoId: video.id,
        format,
        quality,
        dir: downloadDir(),
        onProgress: (p) => {
          entry.progress = p.progress
          entry.speed = p.speed
          entry.eta = p.eta
          if (Date.now() - lastEmit > 300) {
            lastEmit = Date.now()
            emitDownloads()
          }
        },
        onDone: (file) => {
          entry.status = 'done'
          entry.progress = 100
          entry.file = file
          store.save()
          emitDownloads()
        },
        onError: (msg) => {
          entry.status = 'error'
          entry.error = msg
          store.save()
          emitDownloads()
        }
      })
      return entry
    },
    cancelDownload: async (id) => {
      cancelDownload(id)
      const e = store.data.downloads.find((d) => d.id === id)
      if (e && e.status === 'downloading') e.status = 'cancelled'
      store.save()
      emitDownloads()
    },
    removeDownload: async (id, del) => {
      const e = store.data.downloads.find((d) => d.id === id)
      if (e) {
        cancelDownload(id)
        if (del && e.file && existsSync(e.file)) await shell.trashItem(e.file)
      }
      store.data.downloads = store.data.downloads.filter((d) => d.id !== id)
      store.save()
      emitDownloads()
    },
    revealDownload: async (id) => {
      const e = store.data.downloads.find((d) => d.id === id)
      if (e?.file && existsSync(e.file)) shell.showItemInFolder(e.file)
      else await shell.openPath(downloadDir())
    },
    chooseDownloadDir: async () => {
      const win = BrowserWindow.getFocusedWindow()
      const r = await dialog.showOpenDialog(win!, {
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: downloadDir()
      })
      if (r.canceled || !r.filePaths[0]) return null
      store.setSettings({ downloadDir: r.filePaths[0] })
      return r.filePaths[0]
    },
    updateYtdlp: () => updateYtdlp(),

    // ---- app ----
    appInfo: async () => ({
      version: app.getVersion(),
      platform: `${process.platform} ${process.arch}`,
      ytdlp: !!getYtdlp(),
      ffmpeg: !!getFfmpeg(),
      dataDir: app.getPath('userData'),
      downloadDir: downloadDir()
    }),
    openExternal: async (url) => {
      if (/^https?:\/\//.test(url)) await shell.openExternal(url)
    },
    copyText: async (t) => clipboard.writeText(t),
    setFullscreen: async (on) => {
      BrowserWindow.getFocusedWindow()?.setFullScreen(on)
    }
  }
  return h
}
