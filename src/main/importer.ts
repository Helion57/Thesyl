// Import from YouTube (Google Takeout), FreeTube, NewPipe, Invidious, OPML,
// and Thesyl's own backups (old Opentube backups too). Export writes a full Thesyl backup.
import { readFileSync } from 'node:fs'
import type { HistoryEntry, LocalPlaylist, VideoItem } from '@shared/types'
import { store, type Data } from './store'
import { formatDuration, videoThumb } from './youtube/normalize'

export interface ImportResult {
  subscriptions: number
  history: number
  playlists: number
  message: string
}

const CHANNEL_RE = /(UC[\w-]{22})/

function v(id: string, title: string, channel?: { id?: string; name?: string }, durationSec?: number): VideoItem {
  return {
    type: 'video',
    id,
    title: title || id,
    thumbnail: videoThumb(id),
    durationSec: durationSec || undefined,
    duration: formatDuration(durationSec),
    channel: channel?.name ? { id: channel.id ?? '', name: channel.name } : undefined
  }
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

export function importText(text: string, fileName: string): ImportResult {
  const res: ImportResult = { subscriptions: 0, history: 0, playlists: 0, message: '' }
  const addSub = (id: string, name: string, avatar?: string): void => {
    if (!CHANNEL_RE.test(id)) return
    if (!store.data.subscriptions.some((s) => s.id === id)) res.subscriptions++
    store.subscribe({ id, name: name || id, avatar })
  }
  const addHistory = (entries: HistoryEntry[]): void => {
    const known = new Set(store.data.history.map((h) => h.video.id))
    for (const e of entries) {
      if (known.has(e.video.id)) continue
      known.add(e.video.id)
      store.data.history.push(e)
      res.history++
    }
    store.data.history.sort((a, b) => b.watchedAt - a.watchedAt)
  }
  const addPlaylist = (name: string, videos: VideoItem[]): void => {
    const p = store.createPlaylist(name)
    p.videos = videos
    res.playlists++
  }

  const trimmed = text.trim()
  const lower = fileName.toLowerCase()

  // OPML (NewPipe/FreeTube/RSS readers)
  if (trimmed.startsWith('<')) {
    for (const m of trimmed.matchAll(/<outline[^>]*?xmlUrl="[^"]*?channel_id=(UC[\w-]{22})"[^>]*>/g)) {
      const title = m[0].match(/(?:title|text)="([^"]*)"/)?.[1] ?? ''
      addSub(m[1], title.replace(/&amp;/g, '&'))
    }
  }
  // Google Takeout subscriptions.csv
  else if (lower.endsWith('.csv')) {
    const lines = trimmed.split(/\r?\n/)
    for (const line of lines.slice(1)) {
      const [id, , title] = parseCsvLine(line)
      if (id) addSub(id.trim(), (title ?? '').trim())
    }
    // Takeout playlist CSVs: "Video ID,Playlist Video Creation Timestamp"
    if (!res.subscriptions && /video id/i.test(lines[0] ?? '')) {
      const ids = lines
        .slice(1)
        .map((l) => parseCsvLine(l)[0]?.trim())
        .filter((x) => x && x.length === 11)
      if (ids.length) addPlaylist(fileName.replace(/\.csv$/i, '').replace(/-videos$/i, ''), ids.map((id) => v(id, id)))
    }
  }
  // FreeTube .db (newline-delimited JSON)
  else if (lower.endsWith('.db') || (!trimmed.startsWith('[') && trimmed.split('\n').length > 1 && trimmed.startsWith('{"'))) {
    const hist: HistoryEntry[] = []
    for (const line of trimmed.split('\n')) {
      if (!line.trim()) continue
      let o: any
      try {
        o = JSON.parse(line)
      } catch {
        continue
      }
      if (Array.isArray(o.subscriptions)) {
        for (const s of o.subscriptions) addSub(s.id, s.name, s.thumbnail)
      } else if (o.videoId && o.timeWatched) {
        hist.push({
          video: v(o.videoId, o.title, { id: o.authorId, name: o.author }, o.lengthSeconds),
          watchedAt: o.timeWatched,
          progressSec: o.watchProgress ?? 0
        })
      } else if (o.playlistName && Array.isArray(o.videos)) {
        const name = o.playlistName === 'Favorites' ? 'Favorites (FreeTube)' : o.playlistName
        addPlaylist(
          name,
          o.videos.map((x: any) => v(x.videoId, x.title, { id: x.authorId, name: x.author }, Number(x.lengthSeconds)))
        )
      }
    }
    addHistory(hist)
  }
  // JSON formats
  else {
    const o = JSON.parse(trimmed)
    if (o?.app === 'thesyl' || o?.app === 'opentube') {
      restoreBackup(o.data as Data, res)
    } else if (Array.isArray(o?.subscriptions) && o.subscriptions.length && typeof o.subscriptions[0] === 'object') {
      // NewPipe
      for (const s of o.subscriptions) {
        const id = String(s.url ?? '').match(CHANNEL_RE)?.[1]
        if (id) addSub(id, s.name)
      }
    } else if (Array.isArray(o?.subscriptions)) {
      // Invidious
      for (const id of o.subscriptions) addSub(id, id)
      if (Array.isArray(o.watch_history)) {
        const now = Date.now()
        addHistory(o.watch_history.map((id: string, i: number) => ({ video: v(id, id), watchedAt: now - i * 1000, progressSec: 0 })))
      }
      for (const p of o.playlists ?? []) addPlaylist(p.title, (p.videos ?? []).map((id: string) => v(id, id)))
    } else if (Array.isArray(o) && o[0]?.titleUrl !== undefined) {
      // Takeout watch-history.json
      const hist: HistoryEntry[] = []
      for (const e of o) {
        const id = String(e.titleUrl ?? '').match(/v=([\w-]{11})/)?.[1]
        if (!id) continue
        const ch = e.subtitles?.[0]
        hist.push({
          video: v(id, String(e.title ?? '').replace(/^Watched /, ''), {
            id: String(ch?.url ?? '').match(CHANNEL_RE)?.[1],
            name: ch?.name
          }),
          watchedAt: Date.parse(e.time) || Date.now(),
          progressSec: 0
        })
      }
      addHistory(hist)
    } else {
      throw new Error('This file format is not recognised.')
    }
  }

  store.saveNow()
  const parts = []
  if (res.subscriptions) parts.push(`${res.subscriptions} subscriptions`)
  if (res.history) parts.push(`${res.history} history entries`)
  if (res.playlists) parts.push(`${res.playlists} playlists`)
  res.message = parts.length ? `Imported ${parts.join(', ')}.` : 'Nothing new to import.'
  return res
}

function restoreBackup(d: Data, res: ImportResult): void {
  for (const s of d.subscriptions ?? []) {
    if (!store.data.subscriptions.some((x) => x.id === s.id)) res.subscriptions++
    store.subscribe(s)
  }
  const known = new Set(store.data.history.map((h) => h.video.id))
  for (const h of d.history ?? []) {
    if (!known.has(h.video.id)) {
      store.data.history.push(h)
      res.history++
    }
  }
  store.data.history.sort((a, b) => b.watchedAt - a.watchedAt)
  for (const p of d.playlists ?? []) {
    const existing = store.data.playlists.find((x) => x.id === p.id)
    if (existing) {
      const ids = new Set(existing.videos.map((x) => x.id))
      existing.videos.push(...p.videos.filter((x: VideoItem) => !ids.has(x.id)))
    } else {
      store.data.playlists.push(p as LocalPlaylist)
      res.playlists++
    }
  }
  for (const sp of d.savedPlaylists ?? []) {
    if (!store.data.savedPlaylists.some((x) => x.id === sp.id)) store.data.savedPlaylists.push(sp)
  }
  if (d.settings) store.setSettings({ ...d.settings, downloadDir: store.data.settings.downloadDir })
}

export function importFile(path: string): ImportResult {
  return importText(readFileSync(path, 'utf8'), path.split('/').pop() ?? path)
}

export function backupJson(): string {
  const { feedCache: _f, recPool: _r, downloads: _d, ...rest } = store.data
  return JSON.stringify({ app: 'thesyl', exportedAt: new Date().toISOString(), data: rest }, null, 1)
}
