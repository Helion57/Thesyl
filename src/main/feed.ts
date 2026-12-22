// The endless Home feed. recs.ts ranks what is already known; this keeps finding more to rank, so
// scrolling never runs out and every refresh brings something new. Requests are few and spaced:
// YouTube trips bot checks on bursts, especially behind a VPN.
import type { VideoItem } from '@shared/types'
import { composeHomePage, noteImpressions, topInterests } from './recs'
import { store, slimVideo } from './store'
import { log } from './log'

const PAGE = 24
const RECENT = 6 * 3600_000

export interface FeedDeps {
  related(id: string): Promise<VideoItem[]>
  search(query: string, recentOnly: boolean): Promise<VideoItem[]>
  refreshSubscriptions(): Promise<void>
  isBlocked(v: VideoItem): boolean
}

const TOPICS = ['science explained', 'technology', 'documentary', 'comedy', 'gaming', 'music', 'how to build', 'travel', 'cooking', 'history', 'nature', 'sports highlights']

export function createHomeFeed(deps: FeedDeps): (reset: boolean) => Promise<{ items: VideoItem[]; hasMore: boolean }> {
  const served = new Set<string>()
  let recent = new Set<string>()
  const expanded = new Map<string, number>()
  const searched = new Map<string, number>()
  let refilling: Promise<void> | null = null

  const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 400))
  const pick = <T>(list: T[]): T | undefined => {
    // earlier entries (more recent) are likelier
    return list[Math.floor(Math.random() * Math.random() * list.length)]
  }
  const stale = (map: Map<string, number>, key: string): boolean => Date.now() - (map.get(key) ?? 0) > RECENT

  /** Related videos of something you watched, liked or saved; failing that, of something on this page. */
  async function expandSeed(): Promise<void> {
    const d = store.data
    const own = [
      ...d.history.slice(0, 60).filter((h) => h.progressSec > 30).map((h) => h.video.id),
      ...d.playlists.filter((p) => p.id === 'LL' || p.id === 'WL').flatMap((p) => p.videos.slice(0, 15).map((v) => v.id)),
      ...d.feedCache.items.slice(0, 20).map((v) => v.id)
    ].filter((id) => stale(expanded, id))
    const id = pick(own) ?? pick([...served].filter((i) => stale(expanded, i)))
    if (!id) return
    expanded.set(id, Date.now())
    store.rememberRelated(id, (await deps.related(id)).filter((v) => !deps.isBlocked(v)))
  }

  /** A search for one of your interests, or a general topic when there is nothing to go on. */
  async function searchTopic(): Promise<void> {
    const d = store.data
    const mine = [...topInterests(d, 10), ...d.searchHistory.slice(0, 6)].filter((q) => stale(searched, q))
    const q = pick(mine) ?? pick([...TOPICS].sort(() => Math.random() - 0.5).filter((t) => stale(searched, t)))
    if (!q) return
    searched.set(q, Date.now())
    const found = (await deps.search(q, Math.random() < 0.5)).filter((v) => !v.isShort && !v.isLive && !deps.isBlocked(v)).slice(0, 16)
    d.interestPool = [
      ...found.map((video) => ({ video: slimVideo(video), query: q, at: Date.now() })),
      ...d.interestPool.filter((x) => x.query !== q)
    ].slice(0, 480)
    store.save()
  }

  function refill(): Promise<void> {
    refilling ??= (async () => {
      const d = store.data
      // Nothing to go on yet: several different topics, so the first page isn't all one thing.
      const cold = !d.history.length && !d.subscriptions.length && !d.searchHistory.length
      for (const task of cold ? [searchTopic, searchTopic, searchTopic, searchTopic] : [expandSeed, searchTopic, expandSeed]) {
        try {
          await task()
        } catch (e) {
          log.warn('home feed: could not fetch more videos', e)
        }
        await pause()
      }
    })().finally(() => (refilling = null))
    return refilling
  }

  const compose = (hold: Set<string>): VideoItem[] =>
    composeHomePage(store.data, served, hold, { size: PAGE, isBlocked: deps.isBlocked })
  const enough = (page: VideoItem[]): boolean => page.filter((v) => !v.isShort).length >= PAGE / 2

  return async (reset) => {
    if (reset) {
      served.clear()
      const now = Date.now()
      recent = new Set(Object.entries(store.data.impressions).filter(([, [, at]]) => now - at < RECENT).map(([id]) => id))
      const cache = store.data.feedCache
      const subs = deps.refreshSubscriptions().catch((e) => log.warn('home feed: subscriptions failed', e))
      // Only wait for the network when there is nothing cached to show.
      if (!cache.items.length) await subs
    }
    let page = compose(recent)
    if (!enough(page)) {
      await refill()
      page = compose(recent)
    } else {
      void refill()
    }
    // Offline, or truly out of new things: repeats beat an empty page.
    if (!enough(page)) page = compose(new Set())
    for (const v of page) served.add(v.id)
    noteImpressions(store.data.impressions, page.map((v) => v.id), Date.now())
    store.save()
    return { items: page, hasMore: page.length > 0 }
  }
}
