<script setup lang="ts">
import { computed, onActivated, ref } from 'vue'
import type { HistoryEntry, PlaylistItem, VideoItem } from '@shared/types'
import Icon from '@/components/Icon.vue'
import PlaylistCard from '@/components/PlaylistCard.vue'
import VideoCard from '@/components/VideoCard.vue'
import { useColumns } from '@/composables'
import { api } from '@/lib/api'
import { LIKED, WATCH_LATER, useLibrary } from '@/stores/library'
import { useUi } from '@/stores/ui'

defineOptions({ name: 'Library' })
const lib = useLibrary()
const ui = useUi()
const { cols, el } = useColumns(240)
const history = ref<HistoryEntry[]>([])

const recent = computed(() => {
  const seen = new Set<string>()
  const out: VideoItem[] = []
  for (const h of history.value) {
    if (h.video.isShort || seen.has(h.video.id)) continue
    seen.add(h.video.id)
    out.push(h.video)
    if (out.length >= cols.value * 2) break
  }
  return out
})
const wl = computed(() => lib.playlists.find((p) => p.id === WATCH_LATER)?.videos ?? [])
const ll = computed(() => lib.playlists.find((p) => p.id === LIKED)?.videos ?? [])
const playlistCards = computed<PlaylistItem[]>(() => [
  ...lib.playlists
    .filter((p) => p.id !== WATCH_LATER && p.id !== LIKED)
    .map((p) => ({
      type: 'playlist' as const,
      id: p.id,
      title: p.name,
      local: true,
      videoCount: `${p.videos.length}`,
      thumbnail: p.videos[0] ? `https://i.ytimg.com/vi/${p.videos[0].id}/hqdefault.jpg` : ''
    })),
  ...lib.saved.map((s) => ({
    type: 'playlist' as const,
    id: s.id,
    title: s.title,
    thumbnail: s.thumbnail,
    videoCount: s.videoCount,
    channel: s.channel ? { id: '', name: s.channel } : undefined
  }))
])
const doneDownloads = computed(() => ui.downloads.filter((d) => d.status === 'done').length)

onActivated(async () => {
  document.title = 'You - Thesyl'
  history.value = (await api.history()).slice(0, 100)
  lib.reloadPlaylists()
})
</script>

<template>
  <div ref="el" class="page you">
    <div class="me">
      <div class="me-avatar"><Icon name="person" :size="64" /></div>
      <div>
        <h1>You</h1>
        <div class="muted">
          Private profile on this computer • {{ lib.subscriptions.length }} subscriptions • {{ lib.playlists.length }} playlists
        </div>
        <div class="me-btns">
          <RouterLink to="/settings" class="chip"><Icon name="settings" :size="18" /> Settings</RouterLink>
          <RouterLink to="/settings#data" class="chip"><Icon name="upload" :size="18" /> Import or back up</RouterLink>
        </div>
      </div>
    </div>

    <section>
      <div class="sec-head">
        <h2><RouterLink to="/feed/history">History</RouterLink></h2>
        <RouterLink to="/feed/history" class="btn small">View all</RouterLink>
      </div>
      <div v-if="recent.length" class="grid" :style="{ '--cols': cols }">
        <VideoCard v-for="v in recent" :key="v.id" :video="v" />
      </div>
      <p v-else class="muted">Videos you watch will show up here.</p>
    </section>

    <section>
      <div class="sec-head">
        <h2><RouterLink to="/feed/playlists">Playlists</RouterLink></h2>
        <RouterLink to="/feed/playlists" class="btn small">View all</RouterLink>
      </div>
      <div class="grid" :style="{ '--cols': cols }">
        <PlaylistCard
          :playlist="{ type: 'playlist', id: WATCH_LATER, title: 'Watch later', local: true, videoCount: `${wl.length}`, thumbnail: wl[0] ? `https://i.ytimg.com/vi/${wl[0].id}/hqdefault.jpg` : '' }"
        />
        <PlaylistCard
          :playlist="{ type: 'playlist', id: LIKED, title: 'Liked videos', local: true, videoCount: `${ll.length}`, thumbnail: ll[0] ? `https://i.ytimg.com/vi/${ll[0].id}/hqdefault.jpg` : '' }"
        />
        <PlaylistCard v-for="p in playlistCards.slice(0, cols * 2 - 2)" :key="p.id" :playlist="p" />
      </div>
    </section>

    <section>
      <div class="sec-head">
        <h2><RouterLink to="/feed/downloads">Downloads</RouterLink></h2>
        <RouterLink to="/feed/downloads" class="btn small">View all</RouterLink>
      </div>
      <p class="muted">{{ doneDownloads ? `${doneDownloads} videos saved for offline viewing.` : 'Download videos or audio to watch offline. Use Download in any video menu.' }}</p>
    </section>
  </div>
</template>

<style scoped>
.you {
  padding-top: 24px;
}
.me {
  display: flex;
  align-items: center;
  gap: 24px;
  margin-bottom: 32px;
}
.me-avatar {
  width: 120px;
  height: 120px;
  border-radius: 50%;
  background: var(--bg-hover);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
h1 {
  font-size: 36px;
  font-weight: 700;
  margin: 0 0 6px;
}
.me-btns {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.me-btns .chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
section {
  margin-bottom: 32px;
  padding-bottom: 24px;
  border-bottom: 1px solid var(--border);
}
.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}
h2 {
  font-size: 20px;
  font-weight: 700;
  margin: 0;
}
</style>
