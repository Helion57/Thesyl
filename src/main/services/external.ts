// SponsorBlock, Return YouTube Dislike and DeArrow.
// SponsorBlock and DeArrow are queried by a 4-character prefix of the
// SHA-256 of the video id, so the servers can't tell which video you watch.
import type { Branding, DislikeInfo, SponsorSegment } from '@shared/types'
import { fetchJson, sha256Hex } from '../net'

const SB = 'https://sponsor.ajay.app'
const RYD = 'https://returnyoutubedislikeapi.com'

const cache = new Map<string, { at: number; value: unknown }>()
const TTL = 1000 * 60 * 30

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value as T
  const value = await fn()
  cache.set(key, { at: Date.now(), value })
  if (cache.size > 2000) cache.delete(cache.keys().next().value!)
  return value
}

export async function sponsorSegments(videoId: string, categories: string[]): Promise<SponsorSegment[]> {
  if (!categories.length) return []
  return cached(`sb:${videoId}:${categories.join(',')}`, async () => {
    const prefix = (await sha256Hex(videoId)).slice(0, 4)
    const url =
      `${SB}/api/skipSegments/${prefix}?categories=${encodeURIComponent(JSON.stringify(categories))}` +
      `&actionTypes=${encodeURIComponent(JSON.stringify(['skip', 'mute', 'poi', 'full']))}`
    try {
      const data = await fetchJson<
        { videoID: string; segments: { UUID: string; category: string; actionType: string; segment: [number, number] }[] }[]
      >(url, undefined, 8000)
      const entry = data.find((d) => d.videoID === videoId)
      return (entry?.segments ?? [])
        .map((s) => ({ uuid: s.UUID, category: s.category, actionType: s.actionType, start: s.segment[0], end: s.segment[1] }))
        .sort((a, b) => a.start - b.start)
    } catch (e) {
      // 404 just means "no segments for any video with this prefix"
      if ((e as { status?: number }).status === 404) return []
      throw e
    }
  })
}

export async function dislikes(videoId: string): Promise<DislikeInfo | null> {
  return cached(`ryd:${videoId}`, async () => {
    try {
      const d = await fetchJson<{ likes: number; dislikes: number; rating: number }>(
        `${RYD}/votes?videoId=${encodeURIComponent(videoId)}`,
        undefined,
        8000
      )
      return { likes: d.likes, dislikes: d.dislikes, rating: d.rating }
    } catch {
      return null
    }
  })
}

export async function branding(videoId: string): Promise<Branding | null> {
  return cached(`da:${videoId}`, async () => {
    const prefix = (await sha256Hex(videoId)).slice(0, 4)
    try {
      const data = await fetchJson<
        Record<
          string,
          {
            titles: { title: string; original: boolean; votes: number; locked: boolean }[]
            thumbnails: { timestamp?: number; original: boolean; votes: number; locked: boolean }[]
            randomTime?: number
            videoDuration?: number
          }
        >
      >(`${SB}/api/branding/${prefix}`, undefined, 8000)
      const v = data[videoId]
      if (!v) return null
      const title = v.titles.find((t) => !t.original && (t.locked || t.votes >= 0))
      const thumb = v.thumbnails.find((t) => !t.original && (t.locked || t.votes >= 0))
      return {
        title: title?.title.replace(/(^|\s)>(\S)/g, '$1$2'),
        thumbnailTime: thumb?.timestamp
      }
    } catch {
      return null
    }
  })
}
