import { ref } from 'vue'
import type { VideoItem } from '@shared/types'
/** The list of Shorts the Shorts viewer swipes through. */
export const shortsQueue = ref<VideoItem[]>([])
export function setShortsQueue(items: VideoItem[]): void {
  shortsQueue.value = items.filter((v) => v.isShort)
}
