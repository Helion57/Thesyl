// Local, private recommendations. Nothing leaves this computer and no Google account is involved.
//
// What it learns from (all of it already stored locally):
//   - watch history, weighted by recency and by how much of each video you actually watched
//   - liked videos and Watch later (strong and mild positives), subscriptions (a prior)
//   - recent searches
//   - "Not interested" (hide + learn from the title) and "Show less from this channel"
//   - videos you opened and bailed out of within seconds (a mild negative)
//
// How it ranks: channel affinity, topic match (TF-IDF over title words and word pairs),
// "support" (how many of the videos you recently watched list it as related), freshness and a
// subscription boost. Then it re-ranks for diversity (no channel floods the page) and reserves
// slots for exploration, so the feed keeps surfacing things just outside what you already watch.
import type { VideoItem } from '@shared/types'
import type { Data } from './store'

const DAY = 86_400_000
const STOP = new Set(
  (
    'the and for with you your this that from are was were has have had not but all can will just how why what when who which into out over about ' +
    'than then them they their there here its it\'s our his her she him one two new now get got make made like more most very much some any only also ' +
    'video videos official full episode part hd 4k vs ft feat trailer live stream shorts watch best top first last day days time introducing inside explained things people'
  ).split(' ')
)

export function tokens(title: string): string[] {
  const words = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w))
  const out = [...words]
  for (let i = 0; i < words.length - 1; i++) out.push(`${words[i]} ${words[i + 1]}`)
  return out
}

/** "3 days ago" style text to an age in days; undefined when unknown. */
export function ageDays(v: VideoItem, now: number): number | undefined {
  if (v.publishedAt) return Math.max(0, (now - v.publishedAt) / DAY)
  const m = v.published?.match(/(\d+)\s*(second|minute|hour|day|week|month|year)/i)
  if (!m) return undefined
  const n = parseInt(m[1], 10)
  const unit = { second: 1 / 86400, minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase() as 'day']
  return n * unit
}

interface Profile {
  channel: Map<string, number> // normalised 0..1
  topic: Map<string, number> // token -> raw weight
  idf: Map<string, number>
  topicMax: number
  historyCount: number
  watched: Set<string>
}

function completion(v: VideoItem, progressSec: number): number {
  if (v.durationSec && v.durationSec > 0) return Math.min(1, progressSec / v.durationSec)
  return progressSec > 0 ? 0.5 : 0.3
}

export function buildProfile(data: Data, candidateTitles: string[], now = Date.now()): Profile {
  const channelRaw = new Map<string, number>()
  const topic = new Map<string, number>()
  const addChannel = (id: string | undefined, w: number): void => {
    if (id) channelRaw.set(id, (channelRaw.get(id) ?? 0) + w)
  }
  const addTitle = (title: string, w: number): void => {
    for (const t of new Set(tokens(title))) topic.set(t, (topic.get(t) ?? 0) + (t.includes(' ') ? w * 0.7 : w))
  }

  const docFreq = new Map<string, number>()
  let docs = 0
  const countDoc = (title: string): void => {
    docs++
    for (const t of new Set(tokens(title))) docFreq.set(t, (docFreq.get(t) ?? 0) + 1)
  }

  const watched = new Set<string>()
  data.history.slice(0, 1500).forEach((h) => {
    watched.add(h.video.id)
    const ageD = (now - h.watchedAt) / DAY
    const decay = Math.pow(0.5, ageD / 30) // half-life of a month
    const c = completion(h.video, h.progressSec)
    const bailed = !!h.video.durationSec && h.video.durationSec > 120 && h.progressSec > 0 && c < 0.08
    const w = bailed ? -0.25 * decay : decay * (0.25 + 0.75 * c)
    addChannel(h.video.channel?.id, w)
    addTitle(h.video.title, w)
    countDoc(h.video.title)
  })
  for (const h of data.history.slice(1500)) watched.add(h.video.id)

  const liked = data.playlists.find((p) => p.id === 'LL')?.videos ?? []
  liked.forEach((v, i) => {
    const w = 2.5 * Math.pow(0.5, i / 60)
    addChannel(v.channel?.id, w)
    addTitle(v.title, w)
    countDoc(v.title)
  })
  const later = data.playlists.find((p) => p.id === 'WL')?.videos ?? []
  later.forEach((v) => {
    addChannel(v.channel?.id, 0.8)
    addTitle(v.title, 0.8)
  })
  for (const s of data.subscriptions) addChannel(s.id, 1)
  data.searchHistory.slice(0, 25).forEach((q, i) => addTitle(q, 1.2 * Math.pow(0.9, i)))

  for (const t of candidateTitles) countDoc(t)
  const idf = new Map<string, number>()
  for (const [t, df] of docFreq) idf.set(t, Math.log(1 + docs / (1 + df)))

  // dampen so one binge doesn't drown everything else
  let max = 0
  for (const [k, v] of channelRaw) {
    const d = Math.sign(v) * Math.log1p(Math.abs(v))
    channelRaw.set(k, d)
    max = Math.max(max, d)
  }
  const channel = new Map<string, number>()
  for (const [k, v] of channelRaw) channel.set(k, max > 0 ? v / max : 0)

  let topicMax = 0
  for (const [t, w] of topic) topicMax = Math.max(topicMax, Math.max(0, w) * (idf.get(t) ?? 1))
  return { channel, topic, idf, topicMax, historyCount: data.history.length, watched }
}

function topicScore(title: string, p: Profile): number {
  if (!p.topicMax) return 0
  const toks = new Set(tokens(title))
  if (!toks.size) return 0
  let sum = 0
  for (const t of toks) sum += Math.max(0, p.topic.get(t) ?? 0) * (p.idf.get(t) ?? 0)
  // normalise by sqrt(length) so long titles don't win by default; squash into 0..1
  const raw = sum / (p.topicMax * Math.sqrt(toks.size))
  return 1 - Math.exp(-raw * 2.2)
}

/** Words for the Settings page and the interest searches: your strongest topics. */
export function topInterests(data: Data, n = 8): string[] {
  const p = buildProfile(data, [])
  const ranked = [...p.topic.entries()]
    .filter(([t, w]) => w > 0 && !/^\d/.test(t))
    .map(([t, w]) => [t, w * (p.idf.get(t) ?? 1) * (t.includes(' ') ? 1.15 : 1)] as const)
    .sort((a, b) => b[1] - a[1])
  const out: string[] = []
  for (const [t] of ranked) {
    // skip a single word that is already part of a chosen pair
    if (out.some((o) => o.includes(t) || t.includes(o))) continue
    out.push(t)
    if (out.length >= n) break
  }
  return out
}

export interface RecOptions {
  now?: number
  rnd?: () => number
  limit?: number
  isBlocked?: (v: VideoItem) => boolean
  /** ids to leave out entirely (already on screen, or just shown) */
  exclude?: Set<string>
}

/** How often each video was already put in front of you: id -> [times, last time]. */
export type Impressions = Record<string, [number, number]>

/** Shown-but-not-opened videos sink, and recover as the days pass. Returns a 0..1 multiplier. */
export function seenPenalty(imp: Impressions, id: string, now: number): number {
  const hit = imp[id]
  if (!hit) return 1
  return 1 / (1 + 1.5 * hit[0] * Math.pow(0.5, (now - hit[1]) / (2 * DAY)))
}

export function noteImpressions(imp: Impressions, ids: string[], now: number, cap = 4000): void {
  for (const id of ids) {
    const hit = imp[id]
    const faded = hit ? hit[0] * Math.pow(0.5, (now - hit[1]) / (2 * DAY)) : 0
    imp[id] = [Math.round((faded + 1) * 100) / 100, now]
  }
  const keys = Object.keys(imp)
  if (keys.length > cap) for (const k of keys.sort((a, b) => imp[a][1] - imp[b][1]).slice(0, keys.length - cap)) delete imp[k]
}

function viewCount(text: string | undefined): number {
  const m = text?.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i)
  if (!m) return 0
  return parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] ?? '').toLowerCase() as 'k'] ?? 1)
}

/** Two uploads of the same thing: most of their words are shared. */
function nearSame(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 3 || b.size < 3) return false
  let both = 0
  for (const t of a) if (b.has(t)) both++
  return both / (a.size + b.size - both) > 0.7
}

// numbers count here, so parts 1 and 2 of a series stay two videos
const words = (title: string): Set<string> => new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))

export function buildRecommendations(data: Data, extra: VideoItem[] = [], opts: RecOptions = {}): VideoItem[] {
  const now = opts.now ?? Date.now()
  const rnd = opts.rnd ?? Math.random
  const limit = opts.limit ?? 80
  const fb = data.feedback

  // ---- candidates
  const support = new Map<string, number>()
  const recentSource = new Map<string, number>()
  data.history.slice(0, 40).forEach((h, i) => recentSource.set(h.video.id, 1 / (1 + i * 0.15)))
  const cands = new Map<string, VideoItem>()
  const offer = (v: VideoItem): void => {
    if (v.isShort && !v.title) return
    if (!cands.has(v.id)) cands.set(v.id, v)
  }
  for (const r of data.recPool) {
    offer(r.video)
    support.set(r.video.id, (support.get(r.video.id) ?? 0) + (recentSource.get(r.fromId) ?? 0.05))
  }
  for (const v of data.feedCache.items) if ((ageDays(v, now) ?? 99) < 30) offer(v)
  for (const r of data.interestPool) offer(r.video)
  for (const v of extra) offer(v)

  const profile = buildProfile(data, [...cands.values()].map((c) => c.title), now)
  const subs = new Set(data.subscriptions.map((s) => s.id))
  const badTok = new Map<string, number>()
  for (const t of fb.badTitles) for (const k of new Set(tokens(t))) if (!k.includes(' ')) badTok.set(k, (badTok.get(k) ?? 0) + 1)

  type Scored = { v: VideoItem; s: number; chan: number; topic: number; sup: number }
  const scored: Scored[] = []
  for (const v of cands.values()) {
    if (profile.watched.has(v.id) || fb.videos[v.id] || opts.isBlocked?.(v) || v.isLive || v.isUpcoming) continue
    if (opts.exclude?.has(v.id)) continue
    const chId = v.channel?.id
    // adverts and clips under a minute, unless from someone you follow
    if (!v.isShort && v.durationSec && v.durationSec < 61 && !(chId && subs.has(chId))) continue
    const chan = Math.max(0, (chId && profile.channel.get(chId)) || 0)
    const topic = topicScore(v.title, profile)
    const sup = 1 - Math.exp(-(support.get(v.id) ?? 0))
    const age = ageDays(v, now)
    const fresh = age === undefined ? 0.3 : Math.exp(-age / 45)
    let s = 0.38 * chan + 0.3 * topic + 0.14 * sup + 0.1 * fresh + (chId && subs.has(chId) ? 0.12 : 0)
    if (chId && fb.lessChannels[chId]) s *= 0.2
    let bad = 0
    for (const k of new Set(tokens(v.title))) bad += badTok.get(k) ?? 0
    s -= Math.min(0.35, bad * 0.06)
    // a mild nudge for videos other people found worth watching
    s += 0.05 * Math.min(1, Math.log10(viewCount(v.views) + 1) / 7)
    s += rnd() * 0.12 // a different order on every visit
    s *= seenPenalty(data.impressions ?? {}, v.id, now)
    scored.push({ v, s, chan, topic, sup })
  }

  // ---- greedy re-rank: diversity by channel, plus exploration slots
  const cold = profile.historyCount < 6
  const exploreEvery = cold ? 2 : 5
  const byScore = [...scored].sort((a, b) => b.s - a.s)
  // Exploration: videos outside what you already watch (unknown channel, weak topic match) that
  // YouTube still relates to your recent viewing or that are fresh. Random order, decided once.
  const explorePool = scored
    .filter((x) => x.chan < 0.15 && x.topic < 0.35 && (x.sup > 0.05 || x.topic > 0.02))
    .map((x) => ({ x, k: x.sup * 0.5 + (x.s - 0.38 * x.chan) * 0.3 + rnd() * 0.35 }))
    .sort((a, b) => b.k - a.k)
    .map((e) => e.x)
    .slice(0, 60)

  const picked: VideoItem[] = []
  const used = new Set<string>()
  const perChannel = new Map<string, number>()
  const titles: Set<string>[] = []
  const take = (x: Scored): void => {
    used.add(x.v.id)
    const w = words(x.v.title)
    if (titles.some((t) => nearSame(t, w))) return
    titles.push(w)
    picked.push(x.v)
    const c = x.v.channel?.id
    if (c) perChannel.set(c, (perChannel.get(c) ?? 0) + 1)
  }
  while (picked.length < limit && used.size < scored.length) {
    if (picked.length % exploreEvery === exploreEvery - 1) {
      const pool = explorePool.filter((x) => !used.has(x.v.id) && (perChannel.get(x.v.channel?.id ?? '') ?? 0) < 1)
      if (pool.length) {
        take(pool[Math.floor(rnd() * Math.min(pool.length, 12))])
        continue
      }
    }
    let best: Scored | null = null
    let bestS = -Infinity
    for (const x of byScore) {
      if (used.has(x.v.id)) continue
      if (x.s <= bestS) break // sorted by score: nothing further down can beat the current best
      const n = perChannel.get(x.v.channel?.id ?? '') ?? 0
      const adj = x.s * Math.pow(0.6, n)
      if (adj > bestS) (best = x, (bestS = adj))
    }
    if (!best) break
    take(best)
  }
  return picked
}

/**
 * One page of the home feed: mostly recommendations, with fresh uploads from your subscriptions
 * woven in every third slot. `served` is what is already on the page; `recent` is what was shown in
 * the last few hours, held back so that a refresh really is new.
 */
export function composeHomePage(
  data: Data,
  served: Set<string>,
  recent: Set<string>,
  opts: { now?: number; rnd?: () => number; size?: number; isBlocked?: (v: VideoItem) => boolean } = {}
): VideoItem[] {
  const now = opts.now ?? Date.now()
  const size = opts.size ?? 24
  const imp = data.impressions ?? {}
  const watched = new Set(data.history.map((h) => h.video.id))
  const exclude = new Set([...served, ...recent])
  const subs = data.feedCache.items
    .filter(
      (v) =>
        !v.isShort && !v.isLive && !v.isUpcoming && (ageDays(v, now) ?? 99) < 14 &&
        !exclude.has(v.id) && !watched.has(v.id) && !data.feedback.videos[v.id] && !opts.isBlocked?.(v)
    )
    .map((v) => ({ v, k: seenPenalty(imp, v.id, now) * Math.exp(-(ageDays(v, now) ?? 14) / 7) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.v)
  const perChannel = new Map<string, number>()
  const fromSubs = subs
    .filter((v) => {
      const c = v.channel?.id ?? ''
      perChannel.set(c, (perChannel.get(c) ?? 0) + 1)
      return (perChannel.get(c) ?? 0) <= 2
    })
    .slice(0, Math.floor(size / 3))
  for (const v of fromSubs) exclude.add(v.id)
  const recs = buildRecommendations(data, [], { now, rnd: opts.rnd, limit: size * 3, isBlocked: opts.isBlocked, exclude })
  const out: VideoItem[] = []
  let shorts = 0
  let long = 0
  let r = 0
  let s = 0
  while (long < size && (r < recs.length || s < fromSubs.length)) {
    const v = (long % 3 === 0 && s < fromSubs.length) || r >= recs.length ? fromSubs[s++] : recs[r++]
    if (v.isShort) {
      if (shorts++ < 8) out.push(v)
      continue
    }
    out.push(v)
    long++
  }
  return out
}
