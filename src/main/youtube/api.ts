// High-level YouTube functions used by the UI. Everything returns plain data.
import type {
  CaptionTrack,
  Chapter,
  ChannelDetails,
  ChannelSort,
  ChannelTab,
  Comment,
  CommentsPage,
  FeedItem,
  Page,
  PlaylistDetails,
  SearchFilters,
  Storyboard,
  VideoDetails,
  VideoItem
} from '@shared/types'
import { yt, resetClient } from './client'
import { bestThumb, collectTexts, findNodes, flattenItems, onlyVideos, parseDuration, txt, videoThumb } from './normalize'
import { park, take } from './tokens'
import { rememberCaptions, captionUrl } from './streams'
import { netFetch, fetchText, pool } from '../net'
import { log } from '../log'

type AnyObj = any

// ------------------------------------------------------------------ helpers

interface Parked {
  kind: 'feed' | 'watchnext' | 'comments' | 'replies' | 'playlist'
  obj: AnyObj
  channel?: { id: string; name: string; avatar?: string }
}

function feedItems(feed: AnyObj): FeedItem[] {
  // Lazy: several of these are getters that throw when a page has no such section.
  const candidates: (() => AnyObj)[] = [
    () => feed?.results,
    () => feed?.contents?.contents,
    () => feed?.current_tab?.content?.contents,
    () => feed?.page_contents?.contents,
    () => feed?.contents
  ]
  for (const get of candidates) {
    const items = flattenItems(safe(get, null))
    if (items.length) return items
  }
  try {
    return flattenItems([...(feed?.videos ?? []), ...(feed?.playlists ?? []), ...(feed?.channels ?? [])])
  } catch {
    return []
  }
}

function fillChannel(items: FeedItem[], ch?: { id: string; name: string; avatar?: string }): FeedItem[] {
  if (!ch) return items
  for (const it of items) {
    if (it.type === 'video' && (!it.channel || !it.channel.name)) it.channel = { ...ch }
    if (it.type === 'video' && it.channel && !it.channel.id) it.channel.id = ch.id
  }
  return items
}

function hasMore(obj: AnyObj): boolean {
  try {
    return !!obj?.has_continuation
  } catch {
    return false
  }
}

function pageOf(feed: AnyObj, channel?: Parked['channel']): Page {
  return {
    items: fillChannel(feedItems(feed), channel),
    continuation: hasMore(feed) ? park({ kind: 'feed', obj: feed, channel } satisfies Parked) : undefined
  }
}

// ------------------------------------------------------------------ search

export async function search(query: string, filters: SearchFilters = {}): Promise<Page & { correctedQuery?: string }> {
  const y = await yt()
  const res = await y.search(query, {
    type: filters.type && filters.type !== 'all' ? filters.type : undefined,
    upload_date: filters.uploadDate && filters.uploadDate !== 'all' ? filters.uploadDate : undefined,
    duration: filters.duration && filters.duration !== 'all' ? filters.duration : undefined,
    prioritize: filters.sort === 'popularity' ? 'popularity' : undefined,
    features: filters.features?.length ? (filters.features as any) : undefined
  })
  const page = pageOf(res)
  let correctedQuery: string | undefined
  const corr = findNodes(res.results, 'ShowingResultsFor', 1)[0] ?? findNodes(res.results, 'DidYouMean', 1)[0]
  if (corr) correctedQuery = txt(corr.corrected_query ?? corr.text) || undefined
  return { ...page, correctedQuery }
}

export async function suggestions(query: string): Promise<string[]> {
  if (!query.trim()) return []
  const y = await yt()
  try {
    return (await y.getSearchSuggestions(query)).slice(0, 10)
  } catch {
    return []
  }
}

export async function continuation(token: string): Promise<Page> {
  const p = take<Parked>(token)
  if (p.kind === 'watchnext') {
    const next = await p.obj.getWatchNextContinuation()
    return {
      items: flattenItems(next.watch_next_feed ?? []),
      continuation: next.wn_has_continuation ? park({ kind: 'watchnext', obj: next } satisfies Parked) : undefined
    }
  }
  const next = await p.obj.getContinuation()
  return pageOf(next, p.channel)
}

// ------------------------------------------------------------------ video

function chaptersFromDescription(desc: string): Chapter[] {
  const out: Chapter[] = []
  for (const line of desc.split('\n')) {
    const m = line.match(/^\s*[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—:|]?\s*(.+)$/)
    if (m) out.push({ start: parseDuration(m[1]) ?? 0, title: m[2].trim() })
  }
  if (out.length < 2 || out[0].start !== 0) return []
  return out
}

function storyboardOf(info: AnyObj): Storyboard | undefined {
  try {
    const boards: AnyObj[] = info.storyboards?.boards ?? []
    if (!boards.length) return undefined
    const b = [...boards].sort((a, c) => Math.abs(a.thumbnail_width - 160) - Math.abs(c.thumbnail_width - 160))[0]
    return {
      template: b.template_url,
      thumbWidth: b.thumbnail_width,
      thumbHeight: b.thumbnail_height,
      columns: b.columns,
      rows: b.rows,
      count: b.thumbnail_count,
      interval: b.interval ?? 0
    }
  } catch {
    return undefined
  }
}

async function getFullInfo(id: string): Promise<AnyObj> {
  // YouTube sometimes answers one client with a shape the parser chokes on
  // ("Cannot read properties of undefined (reading 'url')"). Try other clients,
  // and once with a fresh session, before giving up.
  const attempts: { client?: string; fresh?: boolean }[] = [{}, { client: 'MWEB' }, { fresh: true }, { client: 'TV' }, { client: 'IOS' }]
  let lastErr: unknown
  for (const a of attempts) {
    try {
      if (a.fresh) resetClient()
      const y = await yt()
      return await y.getInfo(id, a.client ? { client: a.client as any } : undefined)
    } catch (e) {
      lastErr = e
      log.warn(`getInfo(${a.client ?? 'WEB'}${a.fresh ? ', fresh session' : ''}) failed for ${id}: ${e instanceof Error ? e.stack?.split('\n').slice(0, 4).join(' | ') : e}`)
      if (/unavailable|private|removed|terminated|age/i.test(String((e as Error)?.message)) && !/undefined/.test(String((e as Error)?.message))) break
    }
  }
  throw lastErr
}

// Keep the last few VideoInfo objects; live chat needs them.
const infoCache = new Map<string, AnyObj>()
export function cachedInfo(id: string): AnyObj | undefined {
  return infoCache.get(id)
}

export async function video(id: string): Promise<VideoDetails> {
  const info = await getFullInfo(id)
  infoCache.set(id, info)
  if (infoCache.size > 5) infoCache.delete(infoCache.keys().next().value!)

  const bi = info.basic_info ?? {}
  const pi = info.primary_info
  const si = info.secondary_info
  const owner = si?.owner
  const description: string = bi.short_description || txt(si?.description) || ''

  let chapters: Chapter[] = findNodes(info.player_overlays, 'Chapter').map((c: AnyObj) => ({
    title: txt(c.title),
    start: (c.time_range_start_millis ?? 0) / 1000,
    thumbnail: bestThumb(c.thumbnail, 160) || undefined
  }))
  if (!chapters.length) {
    chapters = findNodes(info.engagement_panels, 'MacroMarkersListItem')
      .filter((m: AnyObj) => !m.layout || /CHAPTER/i.test(m.layout))
      .map((m: AnyObj) => ({
        title: txt(m.title),
        start: parseDuration(txt(m.time_description)) ?? 0,
        thumbnail: bestThumb(m.thumbnail, 160) || undefined
      }))
  }
  if (!chapters.length) chapters = chaptersFromDescription(description)
  chapters.sort((a, b) => a.start - b.start)

  let heatmap: number[] = []
  try {
    const markers: AnyObj[] = info.heat_map?.heat_markers ?? findNodes(info.player_overlays, 'HeatMarker')
    heatmap = markers.map((m) => m.heat_marker_intensity_score_normalized ?? 0)
  } catch {
    /* optional */
  }

  const capTracks: AnyObj[] = info.captions?.caption_tracks ?? []
  const captions: CaptionTrack[] = capTracks.map((c) => ({
    id: c.vss_id,
    label: txt(c.name) || c.language_code,
    lang: c.language_code,
    auto: c.kind === 'asr'
  }))
  rememberCaptions(
    id,
    capTracks.map((c) => ({ id: c.vss_id, url: c.base_url }))
  )

  const related = flattenItems(info.watch_next_feed ?? [])
  let musicTracks: VideoDetails['musicTracks'] = []
  try {
    musicTracks = info.music_tracks?.map((t: AnyObj) => ({ song: t.song, artist: t.artist })) ?? []
  } catch {
    /* optional */
  }

  const author = owner?.author
  return {
    id,
    title: txt(pi?.title) || bi.title || '',
    description,
    views: bi.view_count,
    viewsText: txt(pi?.view_count?.view_count ?? pi?.view_count?.original_view_count) || undefined,
    likes: bi.like_count,
    published: [txt(pi?.relative_date), txt(pi?.published)].find((t) => t && t !== 'N/A'),
    publishDate: txt(pi?.published) || bi.publish_date || undefined,
    channel: {
      id: author?.id ?? bi.channel_id ?? bi.channel?.id ?? '',
      name: author?.name ?? bi.author ?? bi.channel?.name ?? '',
      avatar: bestThumb(author?.thumbnails, 88) || undefined,
      verified: !!(author?.is_verified || author?.is_verified_artist),
      subscribers: txt(owner?.subscriber_count) || undefined
    },
    durationSec: bi.duration ?? 0,
    isLive: !!bi.is_live,
    isUpcoming: !!bi.is_upcoming,
    isLiveContent: !!bi.is_live_content,
    isFamilySafe: bi.is_family_safe,
    keywords: bi.keywords ?? [],
    category: bi.category ?? undefined,
    thumbnail: bestThumb(bi.thumbnail, 1280) || videoThumb(id),
    chapters,
    heatmap,
    related,
    relatedContinuation: info.wn_has_continuation ? park({ kind: 'watchnext', obj: info } satisfies Parked) : undefined,
    captions,
    commentCount: txt(info.comments_entry_point_header?.comment_count) || undefined,
    storyboard: storyboardOf(info),
    hasLiveChat: !!info.livechat,
    musicTracks
  }
}

export async function captions(videoId: string, trackId: string): Promise<string> {
  const load = async (): Promise<string> => {
    const base = captionUrl(videoId, trackId)
    if (!base) return ''
    const url = new URL(base)
    url.searchParams.set('fmt', 'vtt')
    return fetchText(url.toString())
  }
  const first = await load()
  if (first.trim()) return first
  // The web client's links are often empty; ask the client we play with instead.
  const info: AnyObj = await (await yt()).getBasicInfo(videoId, { client: 'VISIONOS' })
  const tracks: AnyObj[] = info.captions?.caption_tracks ?? []
  rememberCaptions(
    videoId,
    tracks.map((c) => ({ id: c.vss_id, url: c.base_url })),
    true
  )
  const second = await load()
  if (!second.trim()) throw new Error('YouTube returned no text for this track')
  return second
}

// ------------------------------------------------------------------ comments

function mapComment(thread: AnyObj): Comment | null {
  const c = thread?.comment ?? thread
  if (!c || !c.comment_id) return null
  const replyCount = parseInt(String(c.reply_count ?? '0').replace(/[^\d]/g, ''), 10) || 0
  return {
    id: c.comment_id,
    author: {
      id: c.author?.id,
      name: c.author?.name ?? '',
      avatar: bestThumb(c.author?.thumbnails, 48) || undefined,
      isUploader: !!c.author_is_channel_owner,
      verified: !!c.author?.is_verified
    },
    text: txt(c.content),
    likes: c.like_count && c.like_count !== '0' ? c.like_count : undefined,
    published: c.published_time,
    replyCount,
    replies: thread?.has_replies ? park({ kind: 'replies', obj: thread } satisfies Parked) : undefined,
    pinned: !!c.is_pinned,
    hearted: !!c.is_hearted
  }
}

function commentsPage(res: AnyObj): CommentsPage {
  const items = (res.contents ?? []).map(mapComment).filter(Boolean) as Comment[]
  return {
    count: txt(res.header?.comments_count ?? res.header?.count) || undefined,
    items,
    continuation: res.has_continuation ? park({ kind: 'comments', obj: res } satisfies Parked) : undefined
  }
}

export async function comments(videoId: string, sort: 'top' | 'newest'): Promise<CommentsPage> {
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (attempt) resetClient()
      const y = await yt()
      const res = await y.getComments(videoId, sort === 'newest' ? 'NEWEST_FIRST' : 'TOP_COMMENTS')
      return commentsPage(res)
    } catch (e) {
      lastErr = e
      const msg = e instanceof Error ? e.message : String(e)
      if (/disabled|not found|continuation|did not have any content/i.test(msg)) return { items: [], disabled: true }
      log.warn(`comments(${videoId}) attempt ${attempt + 1} failed: ${e instanceof Error ? e.stack?.split('\n').slice(0, 4).join(' | ') : msg}`)
    }
  }
  throw lastErr
}

export async function commentsContinuation(token: string): Promise<CommentsPage> {
  const p = take<Parked>(token)
  const next = await p.obj.getContinuation()
  return commentsPage(next)
}

export async function commentReplies(token: string): Promise<CommentsPage> {
  const p = take<Parked>(token)
  let thread: AnyObj
  if (p.kind === 'replies' && !p.obj.__loaded) {
    thread = await p.obj.getReplies()
    thread.__loaded = true
  } else {
    thread = await p.obj.getContinuation()
    thread.__loaded = true
  }
  const items = (thread.replies ?? []).map(mapComment).filter(Boolean) as Comment[]
  for (const i of items) i.replies = undefined
  let more: string | undefined
  try {
    if (thread.has_continuation) more = park({ kind: 'replies', obj: thread } satisfies Parked)
  } catch {
    /* no more */
  }
  return { items, continuation: more }
}

// ------------------------------------------------------------------ channels

const channelCache = new Map<string, { at: number; ch: AnyObj }>()

async function resolveChannelId(id: string): Promise<string> {
  if (/^UC[\w-]{22}$/.test(id)) return id
  const y = await yt()
  const url = id.startsWith('@') ? `https://www.youtube.com/${id}` : `https://www.youtube.com/channel/${id}`
  const ep = await y.resolveURL(url)
  const bid = ep?.payload?.browseId
  if (!bid) throw new Error('Channel not found')
  return bid
}

async function channelObj(id: string): Promise<AnyObj> {
  const hit = channelCache.get(id)
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.ch
  const y = await yt()
  const ch = await y.getChannel(id)
  channelCache.set(id, { at: Date.now(), ch })
  if (channelCache.size > 20) channelCache.delete(channelCache.keys().next().value!)
  return ch
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export async function channel(rawId: string): Promise<ChannelDetails> {
  const id = await resolveChannelId(rawId)
  const ch = await channelObj(id)
  const md = ch.metadata ?? {}
  const header = ch.header
  let banner: string | undefined
  let texts: string[] = []
  if (header?.type === 'PageHeader') {
    banner = bestThumb(header.content?.banner?.image, 1280) || undefined
    texts = collectTexts(header.content?.metadata)
  } else if (header) {
    banner = bestThumb(header.banner, 1280) || undefined
    texts = [txt(header.subscribers), txt(header.videos_count), txt(header.channel_handle)].filter(Boolean)
  }
  const handle = texts.find((t) => t.startsWith('@')) ?? md.vanity_channel_url?.match(/@[^/]+/)?.[0]
  const subscribers = texts.find((t) => /subscriber/i.test(t))
  const videoCount = texts.find((t) => /video/i.test(t))

  const tabs: ChannelTab[] = []
  if (safe(() => ch.has_videos, false)) tabs.push('videos')
  if (safe(() => ch.has_shorts, false)) tabs.push('shorts')
  if (safe(() => ch.has_live_streams, false)) tabs.push('streams')
  if (safe(() => ch.has_podcasts, false)) tabs.push('podcasts')
  if (safe(() => ch.has_playlists, false)) tabs.push('playlists')
  if (!tabs.length) tabs.push('videos')

  const details: ChannelDetails = {
    id,
    name: md.title ?? '',
    avatar: bestThumb(md.avatar ?? md.thumbnail, 176) || undefined,
    banner,
    handle,
    subscribers,
    videoCount,
    description: md.description,
    verified: texts.some((t) => /verified/i.test(t)) || undefined,
    tabs
  }

  try {
    if (safe(() => ch.has_about, false)) {
      const about: AnyObj = await ch.getAbout()
      const m = about.metadata ?? about
      details.description = txt(m.description) || details.description
      details.country = txt(m.country) || undefined
      details.joined = txt(m.joined_date) || undefined
      details.totalViews = txt(m.view_count) || undefined
      details.subscribers ||= txt(m.subscriber_count) || undefined
      details.videoCount ||= txt(m.video_count) || undefined
      details.links = (m.links ?? [])
        .map((l: AnyObj) => ({ title: txt(l.title), url: txt(l.link) }))
        .filter((l: { url: string }) => l.url)
        .map((l: { title: string; url: string }) => ({ ...l, url: l.url.startsWith('http') ? l.url : `https://${l.url}` }))
    }
  } catch (e) {
    log.warn('channel about failed', e)
  }
  return details
}

export async function channelTab(rawId: string, tab: ChannelTab, sort: ChannelSort = 'latest'): Promise<Page> {
  const id = await resolveChannelId(rawId)
  const ch = await channelObj(id)
  const md = ch.metadata ?? {}
  const ref = { id, name: md.title ?? '', avatar: bestThumb(md.avatar ?? md.thumbnail, 88) || undefined }
  let t: AnyObj
  switch (tab) {
    case 'shorts':
      t = await ch.getShorts()
      break
    case 'streams':
      t = await ch.getLiveStreams()
      break
    case 'playlists':
      t = await ch.getPlaylists()
      break
    case 'podcasts':
      t = await ch.getPodcasts()
      break
    default:
      t = await ch.getVideos()
  }
  if (sort !== 'latest') {
    const filters: string[] = safe(() => t.sort_filters, [])
    const want = sort === 'popular' ? /popular/i : /oldest/i
    const f = filters.find((x) => want.test(x))
    if (f) t = await t.applySort(f)
    else {
      const chips: string[] = safe(() => t.filters, [])
      const chip = chips.find((x) => want.test(x))
      if (chip) t = await t.applyFilter(chip)
    }
  }
  const page = pageOf(t, ref)
  if (tab === 'shorts') for (const i of page.items) if (i.type === 'video') i.isShort = true
  return page
}

export async function channelSearch(rawId: string, query: string): Promise<Page> {
  const id = await resolveChannelId(rawId)
  const ch = await channelObj(id)
  const res = await ch.search(query)
  const md = ch.metadata ?? {}
  return pageOf(res, { id, name: md.title ?? '' })
}

// ------------------------------------------------------------------ playlists

export async function playlist(id: string): Promise<PlaylistDetails> {
  const y = await yt()
  const pl: AnyObj = await y.getPlaylist(id)
  const info = pl.info ?? {}
  const items = onlyVideos(flattenItems(pl.items ?? []))
  const author = info.author
  return {
    id,
    title: info.title ?? '',
    description: info.description || undefined,
    channel: author ? { id: author.id ?? '', name: author.name ?? txt(author), avatar: bestThumb(author.thumbnails, 68) || undefined } : undefined,
    videoCount: info.total_items || undefined,
    views: info.views || undefined,
    updated: info.last_updated || undefined,
    thumbnail: bestThumb(info.thumbnails, 720) || items[0]?.thumbnail,
    items,
    continuation: pl.has_continuation ? park({ kind: 'playlist', obj: pl } satisfies Parked) : undefined
  }
}

export async function playlistContinuation(token: string): Promise<{ items: VideoItem[]; continuation?: string }> {
  const p = take<Parked>(token)
  const next: AnyObj = await p.obj.getContinuation()
  return {
    items: onlyVideos(flattenItems(next.items ?? [])),
    continuation: next.has_continuation ? park({ kind: 'playlist', obj: next } satisfies Parked) : undefined
  }
}

// ------------------------------------------------------------------ urls

export async function resolveUrl(
  input: string
): Promise<{ kind: 'video' | 'channel' | 'playlist' | 'search'; id: string; t?: number } | null> {
  let url: URL
  try {
    url = new URL(input.trim().startsWith('http') ? input.trim() : `https://${input.trim()}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^www\.|^m\.|^music\./, '')
  if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return null
  const t = parseInt(url.searchParams.get('t') ?? '', 10) || undefined
  if (host === 'youtu.be') return { kind: 'video', id: url.pathname.slice(1, 12), t }
  const v = url.searchParams.get('v')
  if (v) return { kind: 'video', id: v, t }
  const m = url.pathname.match(/^\/(shorts|live|embed|v)\/([\w-]{11})/)
  if (m) return { kind: 'video', id: m[2], t }
  const list = url.searchParams.get('list')
  if (list) return { kind: 'playlist', id: list }
  const c = url.pathname.match(/^\/channel\/(UC[\w-]{22})/)
  if (c) return { kind: 'channel', id: c[1] }
  if (url.pathname.startsWith('/results')) return { kind: 'search', id: url.searchParams.get('search_query') ?? '' }
  if (url.pathname.match(/^\/(@[^/]+|c\/[^/]+|user\/[^/]+)/)) {
    try {
      const y = await yt()
      const ep: AnyObj = await y.resolveURL(url.toString())
      const bid = ep?.payload?.browseId
      if (bid) return { kind: 'channel', id: bid }
    } catch {
      /* fall through */
    }
  }
  return null
}

// ------------------------------------------------------------------ home & explore

export const EXPLORE: Record<string, string> = {
  Music: 'music',
  Gaming: 'gaming',
  News: 'news today',
  Sports: 'sports highlights',
  Learning: 'explained',
  Podcasts: 'podcast full episode',
  Science: 'science',
  Technology: 'tech review',
  Comedy: 'comedy',
  Cooking: 'cooking recipe',
  Travel: 'travel vlog',
  Movies: 'movie trailer'
}

export async function explore(category: string): Promise<Page> {
  const q = EXPLORE[category] ?? category
  const res = await search(q, { type: 'video', uploadDate: 'week', sort: 'popularity' })
  return res
}

export async function home(): Promise<Page> {
  const y = await yt()
  try {
    const feed: AnyObj = await y.getHomeFeed()
    const page = pageOf(feed)
    if (page.items.filter((i) => i.type === 'video').length >= 8) return page
  } catch (e) {
    log.info('home feed unavailable without an account; using explore mix', e)
  }
  // No account = no YouTube home. Mix a few popular categories instead.
  const cats = ['Music', 'Gaming', 'News', 'Technology', 'Science', 'Comedy']
  const pages = await Promise.allSettled(cats.map((c) => explore(c)))
  const lists = pages.map((p) => (p.status === 'fulfilled' ? p.value.items.filter((i) => i.type === 'video' && !i.isShort) : []))
  const mixed: FeedItem[] = []
  for (let i = 0; i < 12; i++) for (const l of lists) if (l[i]) mixed.push(l[i])
  return { items: mixed }
}

// ------------------------------------------------------------------ subscriptions feed (RSS)

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

export function parseRss(xml: string, avatar?: string): VideoItem[] {
  const out: VideoItem[] = []
  const channelName = decodeXml(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] ?? '')
  const channelId = xml.match(/<yt:channelId>([^<]+)<\/yt:channelId>/)?.[1] ?? ''
  for (const entry of xml.split('<entry>').slice(1)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]
    if (!id) continue
    const title = decodeXml(entry.match(/<title>([^<]*)<\/title>/)?.[1] ?? '')
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1]
    const link = entry.match(/<link rel="alternate" href="([^"]+)"/)?.[1] ?? ''
    const views = entry.match(/<media:statistics views="(\d+)"/)?.[1]
    const desc = decodeXml(entry.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] ?? '')
    out.push({
      type: 'video',
      id,
      title,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      publishedAt: published ? Date.parse(published) : undefined,
      views: views ? `${views} views` : undefined,
      channel: { id: channelId, name: channelName, avatar },
      isShort: link.includes('/shorts/'),
      description: desc.slice(0, 300)
    })
  }
  return out
}

const perChannel = new Map<string, { at: number; items: VideoItem[] }>()

async function channelLatest(sub: { id: string; name: string; avatar?: string }, force: boolean): Promise<VideoItem[]> {
  const hit = perChannel.get(sub.id)
  if (hit && !force && Date.now() - hit.at < 10 * 60 * 1000) return hit.items
  let items: VideoItem[]
  try {
    const res = await netFetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${sub.id}`)
    if (!res.ok) throw new Error(`RSS ${res.status}`)
    items = parseRss(await res.text(), sub.avatar)
  } catch (e) {
    // RSS occasionally breaks; fall back to the channel's videos tab.
    log.warn(`RSS failed for ${sub.name}, using channel page`, e)
    const page = await channelTab(sub.id, 'videos')
    items = onlyVideos(page.items).slice(0, 15)
  }
  perChannel.set(sub.id, { at: Date.now(), items })
  return items
}

export async function subscriptionFeed(
  subs: { id: string; name: string; avatar?: string }[],
  force: boolean
): Promise<{ items: VideoItem[]; errors: string[] }> {
  const errors: string[] = []
  const results = await pool(subs, 8, async (s) => {
    try {
      return await channelLatest(s, force)
    } catch {
      errors.push(s.name)
      return [] as VideoItem[]
    }
  })
  const all = results.flat()
  all.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
  return { items: all, errors }
}

// ------------------------------------------------------------------ health check

export async function videoDurationFallback(id: string): Promise<number | undefined> {
  try {
    const y = await yt()
    const info = await y.getBasicInfo(id, { client: 'VISIONOS' })
    return info.basic_info.duration
  } catch {
    return undefined
  }
}
