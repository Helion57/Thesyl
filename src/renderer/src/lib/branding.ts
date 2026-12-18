// DeArrow: community-written titles and thumbnails, when enabled in settings.
import { reactive } from 'vue'
import type { Branding } from '@shared/types'
import { api } from './api'

const cache = reactive(new Map<string, Branding | null>())
const pending = new Set<string>()

export function brandingFor(id: string): Branding | null | undefined {
  if (!cache.has(id) && !pending.has(id)) {
    pending.add(id)
    api
      .branding(id)
      .then((b) => cache.set(id, b))
      .catch(() => cache.set(id, null))
      .finally(() => pending.delete(id))
  }
  return cache.get(id)
}

export function dearrowThumb(id: string, time: number): string {
  return `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${id}&time=${time}`
}
