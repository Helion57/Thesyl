// Remembers what cards already know about a video, so the watch page can show a title,
// channel and thumbnail the instant a click lands, before any network request returns.
import type { VideoItem } from '@shared/types'

const seeds = new Map<string, VideoItem>()

export function rememberSeed(v: VideoItem): void {
  if (v.type !== 'video' || !v.id) return
  if (seeds.size > 600) seeds.delete(seeds.keys().next().value as string)
  seeds.set(v.id, v)
}

export function seedFor(id: string | null): VideoItem | null {
  return id ? (seeds.get(id) ?? null) : null
}
