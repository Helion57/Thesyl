// Turns youtubei.js parser nodes into Opentube's plain data types.
// YouTube renames and reshapes these structures often, so every accessor here is
// defensive: an unknown shape yields `null` instead of throwing.
import type { ChannelItem, ChannelRef, FeedItem, PlaylistItem, VideoItem } from '@shared/types'

type AnyNode = any

export function txt(t: AnyNode): string {
  if (t == null) return ''
  if (typeof t === 'string') return t
  if (typeof t === 'number') return String(t)
  if (typeof t.toString === 'function' && t.toString !== Object.prototype.toString) {
    const s = t.toString()
    if (s && s !== '[object Object]') return s
  }
  if (typeof t.text === 'string') return t.text
  if (typeof t.content === 'string') return t.content
  if (Array.isArray(t.runs)) return t.runs.map((r: AnyNode) => r.text ?? '').join('')
  return ''
}

/** Pick the best thumbnail around a target width. */
export function bestThumb(thumbs: AnyNode, target = 480): string {
  const list: { url: string; width?: number }[] = Array.isArray(thumbs)
    ? thumbs
    : Array.isArray(thumbs?.thumbnails)
      ? thumbs.thumbnails
      : Array.isArray(thumbs?.image)
        ? thumbs.image
        : []
  if (!list.length) return ''
  const sorted = [...list].filter((t) => t?.url).sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  const pick = sorted.find((t) => (t.width ?? 0) >= target) ?? sorted[sorted.length - 1]
  return fixUrl(pick?.url ?? '')
}

export function fixUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('//')) return `https:${url}`
  return url
}

export function videoThumb(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

export function parseDuration(text: string): number | undefined {
  if (!text) return undefined
  const parts = text.trim().split(':').map((p) => parseInt(p, 10))
  if (parts.some((p) => Number.isNaN(p))) return undefined
  return parts.reduce((acc, p) => acc * 60 + p, 0)
}

export function formatDuration(sec?: number): string | undefined {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return undefined
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

function authorRef(a: AnyNode): ChannelRef | undefined {
  if (!a) return undefined
  const id = a.id && a.id !== 'N/A' ? a.id : a.endpoint?.payload?.browseId
  const name = txt(a.name)
  if (!id && !name) return undefined
  return {
    id: id ?? '',
    name,
    avatar: bestThumb(a.thumbnails, 68) || undefined,
    verified: !!(a.is_verified || a.is_verified_artist)
  }
}

function badgeLive(badges: AnyNode): boolean {
  if (!Array.isArray(badges)) return false
  return badges.some((b: AnyNode) => /live/i.test(b?.label ?? b?.text ?? '') || b?.style === 'BADGE_STYLE_TYPE_LIVE_NOW')
}

function overlayDuration(overlays: AnyNode): string | undefined {
  if (!Array.isArray(overlays)) return undefined
  for (const o of overlays) {
    if (o?.type === 'ThumbnailOverlayTimeStatus' && o.text && !/live|short/i.test(o.text)) return o.text
  }
  return undefined
}

function browseIdFrom(endpoint: AnyNode): string | undefined {
  return endpoint?.payload?.browseId ?? endpoint?.metadata?.url?.match?.(/channel\/(UC[\w-]+)/)?.[1]
}

/** Collect every text run inside a node tree (used for header metadata). */
export function collectTexts(node: AnyNode, out: string[] = [], depth = 0, seen = new Set<AnyNode>()): string[] {
  if (!node || depth > 8 || typeof node !== 'object' || seen.has(node)) return out
  seen.add(node)
  if (node.constructor?.name === 'Text' || (typeof node.text === 'string' && Array.isArray(node.runs))) {
    const s = txt(node)
    if (s) out.push(s)
    return out
  }
  for (const v of Array.isArray(node) ? node : Object.values(node)) {
    if (v && typeof v === 'object') collectTexts(v, out, depth + 1, seen)
  }
  return out
}

/** Find all nodes of a given type anywhere inside a tree. */
export function findNodes(root: AnyNode, type: string, max = 500): AnyNode[] {
  const out: AnyNode[] = []
  const seen = new Set<AnyNode>()
  const walk = (n: AnyNode, depth: number): void => {
    if (!n || typeof n !== 'object' || seen.has(n) || depth > 30 || out.length >= max) return
    seen.add(n)
    if (n.type === type) out.push(n)
    for (const v of Array.isArray(n) ? n : Object.values(n)) {
      if (v && typeof v === 'object') walk(v, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

function lockup(node: AnyNode): FeedItem | null {
  const id: string | undefined = node.content_id
  if (!id) return null
  const meta = node.metadata
  const title = txt(meta?.title)
  const rows: AnyNode[] = meta?.metadata?.metadata_rows ?? []
  const rowTexts: string[][] = rows.map((r) => (r.metadata_parts ?? []).map((p: AnyNode) => txt(p.text)).filter(Boolean))
  const image = node.content_image
  const thumbView = image?.primary_thumbnail ?? image
  const thumbs = thumbView?.image
  const overlays: AnyNode[] = thumbView?.overlays ?? []
  const badgeTexts: string[] = []
  for (const o of overlays) for (const b of o?.badges ?? []) if (b?.text) badgeTexts.push(b.text)

  const avatarImg = meta?.image?.avatar?.image ?? meta?.image?.avatars?.[0]?.image
  // Channel pages leave the channel name out, so the first row is already views and date.
  const isStat = (t: string): boolean => /\b(views?|watching|ago|streamed|premieres?|scheduled)\b/i.test(t) || /^\d[\d.,]*\s*[KMB]?$/i.test(t)
  const firstIsStats = !!rowTexts[0]?.length && rowTexts[0].length > 1 && rowTexts[0].some(isStat) && !rowTexts[1]?.some(isStat)
  const channelName = firstIsStats ? '' : (rowTexts[0]?.[0] ?? '')
  const channelId =
    browseIdFrom(meta?.image?.renderer_context?.command_context?.on_tap) ??
    browseIdFrom(rows[0]?.metadata_parts?.[0]?.text?.endpoint) ??
    findChannelIdDeep(meta)

  switch (node.content_type) {
    case 'VIDEO':
    case 'SHORT':
    case 'CLIP':
    case 'MOVIE': {
      const durationText = badgeTexts.find((t) => /^\d+(:\d+)+$/.test(t))
      const live = badgeTexts.some((t) => /live/i.test(t))
      const info: string[] = (firstIsStats ? rowTexts[0] : rowTexts.slice(1).flat()) ?? []
      return {
        type: 'video',
        id,
        title,
        thumbnail: bestThumb(thumbs) || videoThumb(id),
        duration: durationText,
        durationSec: parseDuration(durationText ?? ''),
        views: info.find((t) => /view|watching/i.test(t)) ?? info.find((t) => /^\d[\d.,]*\s*[KMB]?$/i.test(t)),
        published: info.find((t) => /ago|streamed|premiere|scheduled/i.test(t)),
        channel: channelName ? { id: channelId ?? '', name: channelName, avatar: bestThumb(avatarImg, 68) || undefined } : undefined,
        isLive: live,
        isShort: node.content_type === 'SHORT'
      }
    }
    case 'PLAYLIST':
    case 'PODCAST':
    case 'ALBUM': {
      const count = badgeTexts.find((t) => /\d/.test(t))
      return {
        type: 'playlist',
        id,
        title,
        thumbnail: bestThumb(thumbs),
        videoCount: count,
        channel: channelName ? { id: channelId ?? '', name: channelName } : undefined
      }
    }
    case 'CHANNEL':
      return { type: 'channel', id, name: title, avatar: bestThumb(thumbs, 88) || undefined }
    default:
      return null
  }
}

function findChannelIdDeep(node: AnyNode): string | undefined {
  let s = ''
  try {
    s = JSON.stringify(node ?? {})
  } catch {
    return undefined
  }
  return s?.match(/"browseId":"(UC[\w-]{22})"/)?.[1] ?? s?.match(/"browse_id":"(UC[\w-]{22})"/)?.[1]
}

/** Normalise a single node into a feed item, or null if it isn't one. */
export function normalizeItem(node: AnyNode): FeedItem | null {
  if (!node) return null
  try {
    switch (node.type) {
      case 'Video':
      case 'CompactVideo':
      case 'GridVideo':
      case 'PlaylistPanelVideo':
      case 'WatchCardCompactVideo': {
        const id = node.video_id ?? node.id
        if (!id) return null
        const lengthText = txt(node.length_text ?? node.duration) || overlayDuration(node.thumbnail_overlays)
        const live = badgeLive(node.badges) || /live/i.test(overlayDuration(node.thumbnail_overlays) ?? '') || !!node.is_live
        return {
          type: 'video',
          id,
          title: txt(node.title),
          thumbnail: bestThumb(node.thumbnails) || videoThumb(id),
          duration: lengthText || undefined,
          durationSec: parseDuration(lengthText ?? ''),
          views: txt(node.short_view_count ?? node.view_count ?? node.views) || undefined,
          published: txt(node.published) || undefined,
          channel: authorRef(node.author),
          description: txt(node.description_snippet ?? node.description) || undefined,
          isLive: live,
          isUpcoming: !!node.upcoming
        }
      }
      case 'PlaylistVideo': {
        if (!node.id) return null
        return {
          type: 'video',
          id: node.id,
          title: txt(node.title),
          thumbnail: bestThumb(node.thumbnails) || videoThumb(node.id),
          duration: node.duration?.text || undefined,
          durationSec: node.duration?.seconds || undefined,
          views: txt(node.video_info).split('•')[0]?.trim() || undefined,
          published: txt(node.video_info).split('•')[1]?.trim() || undefined,
          channel: authorRef(node.author)
        }
      }
      case 'ReelItem': {
        if (!node.id) return null
        return {
          type: 'video',
          id: node.id,
          title: txt(node.title),
          thumbnail: bestThumb(node.thumbnails) || videoThumb(node.id),
          views: txt(node.views) || undefined,
          isShort: true
        }
      }
      case 'ShortsLockupView': {
        const id =
          node.on_tap_endpoint?.payload?.videoId ?? node.entity_id?.replace(/^shorts-shelf-item-/, '') ?? undefined
        if (!id) return null
        return {
          type: 'video',
          id,
          title: txt(node.overlay_metadata?.primary_text) || node.accessibility_text || '',
          thumbnail: bestThumb(node.thumbnail_view_model?.image ?? node.thumbnail) || videoThumb(id),
          views: txt(node.overlay_metadata?.secondary_text) || undefined,
          isShort: true
        }
      }
      case 'LockupView':
        return lockup(node)
      case 'Channel':
      case 'GridChannel': {
        const author = node.author
        const id = node.id ?? author?.id
        if (!id) return null
        const subs = txt(node.subscriber_count ?? node.subscribers)
        const videoCount = txt(node.video_count)
        // YouTube sometimes puts the @handle in subscriber_count and the subs in video_count
        const handle = [subs, videoCount].find((t) => t.startsWith('@'))
        const subscribers = [subs, videoCount].find((t) => /subscriber/i.test(t))
        return {
          type: 'channel',
          id,
          name: txt(author?.name),
          avatar: bestThumb(author?.thumbnails, 88) || undefined,
          handle,
          subscribers,
          videoCount: [subs, videoCount].find((t) => /video/i.test(t)),
          description: txt(node.description_snippet) || undefined,
          verified: !!author?.is_verified
        } satisfies ChannelItem
      }
      case 'Playlist':
      case 'GridPlaylist':
      case 'GridShow': {
        if (!node.id) return null
        const author = node.author
        return {
          type: 'playlist',
          id: node.id,
          title: txt(node.title),
          thumbnail: bestThumb(node.thumbnails ?? node.thumbnail_renderer?.thumbnail),
          videoCount: txt(node.video_count_short ?? node.video_count) || undefined,
          channel: author ? (typeof author.name === 'string' ? authorRef(author) : { id: '', name: txt(author) }) : undefined
        } satisfies PlaylistItem
      }
      case 'RichItem':
        return normalizeItem(node.content)
      default:
        return null
    }
  } catch {
    return null
  }
}

/**
 * Flatten any list of nodes (search results, shelves, grids, sections) into
 * feed items, recursing into containers.
 */
export function flattenItems(nodes: AnyNode, depth = 0, out: FeedItem[] = [], seen = new Set<string>()): FeedItem[] {
  if (!nodes || depth > 6) return out
  const list: AnyNode[] = Array.isArray(nodes) ? nodes : [nodes]
  for (const n of list) {
    if (!n || typeof n !== 'object') continue
    const item = normalizeItem(n)
    if (item) {
      const key = `${item.type}:${item.id}`
      if (!seen.has(key) && item.id) {
        seen.add(key)
        out.push(item)
      }
      continue
    }
    // Ads and promos are skipped by never matching above.
    if (/Ad|Promoted|Banner|Merch|Message|ContinuationItem|ChipCloud|FeedFilter/.test(n.type ?? '')) continue
    const children = n.contents ?? n.items ?? n.content ?? n.videos ?? n.cards
    if (children) flattenItems(children, depth + 1, out, seen)
  }
  return out
}

export function onlyVideos(items: FeedItem[]): VideoItem[] {
  return items.filter((i): i is VideoItem => i.type === 'video')
}
