<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { DislikeInfo, FeedItem, VideoItem } from '@shared/types'
import Avatar from '@/components/Avatar.vue'
import Icon from '@/components/Icon.vue'
import SubscribeButton from '@/components/SubscribeButton.vue'
import Description from '@/components/Description.vue'
import Comments from '@/components/Comments.vue'
import CompactVideo from '@/components/CompactVideo.vue'
import PlaylistCard from '@/components/PlaylistCard.vue'
import LiveChat from '@/components/LiveChat.vue'
import QueuePanel from '@/components/QueuePanel.vue'
import { api, plain } from '@/lib/api'
import { compact } from '@/lib/format'
import { useInfinite } from '@/composables'
import { usePlayer } from '@/stores/player'
import { useSettings } from '@/stores/settings'
import { useLibrary } from '@/stores/library'
import { useUi } from '@/stores/ui'
import { brandingFor } from '@/lib/branding'

const route = useRoute()
const player = usePlayer()
const settings = useSettings()
const lib = useLibrary()
const ui = useUi()

const ryd = ref<DislikeInfo | null>(null)
const related = ref<FeedItem[]>([])
const relatedCont = ref<string | undefined>()
const loadingRelated = ref(false)
const sentinel = ref<HTMLElement | null>(null)
const shareOpen = ref(false)
const shareAtTime = ref(false)

const d = computed(() => player.details)
const theater = computed(() => settings.s.theaterMode)
const title = computed(() => (d.value && settings.s.dearrow && brandingFor(d.value.id)?.title) || d.value?.title || player.summary?.title || '')
const likes = computed(() => d.value?.likes ?? ryd.value?.likes)
const ratio = computed(() => {
  const r = ryd.value
  if (!r || r.likes + r.dislikes === 0) return null
  return r.likes / (r.likes + r.dislikes)
})
const relatedVisible = computed(() => {
  const blocked = new Set(settings.s.blockedChannels.map((b) => b.id))
  return related.value.filter((i) => !(i.type === 'video' && i.channel && blocked.has(i.channel.id)) && !(settings.s.hideShorts && i.type === 'video' && i.isShort))
})
const shareUrl = computed(() => {
  const base = `https://youtu.be/${player.videoId}`
  return shareAtTime.value ? `${base}?t=${Math.floor(player.currentTime)}` : base
})
const summaryItem = computed<VideoItem | null>(() => player.summary)

async function syncRoute(): Promise<void> {
  const v = String(route.query.v ?? '')
  if (!v) return
  const t = parseInt(String(route.query.t ?? '0'), 10) || 0
  const list = route.query.list ? String(route.query.list) : null
  const localId = route.query.local ? String(route.query.local) : null

  if (list && player.queue?.playlistId !== list) {
    try {
      const local = lib.playlists.find((p) => p.id === list)
      if (local) {
        const i = local.videos.findIndex((x) => x.id === v)
        player.queue = { title: local.name, playlistId: list, local: true, items: plain(local.videos), index: Math.max(0, i) }
      } else {
        const pl = await api.playlist(list)
        const i = pl.items.findIndex((x) => x.id === v)
        player.queue = { title: pl.title, playlistId: list, items: pl.items, index: Math.max(0, i) }
      }
    } catch {
      /* play the video without a queue */
    }
  }
  const local = localId ? (ui.downloads.find((x) => x.id === localId) ?? null) : null
  await player.load(v, t, { local })
}

async function more(): Promise<void> {
  if (!relatedCont.value || loadingRelated.value) return
  loadingRelated.value = true
  try {
    const r = await api.continuation(relatedCont.value)
    const seen = new Set(related.value.map((x) => x.id))
    related.value.push(...r.items.filter((x) => !seen.has(x.id)))
    relatedCont.value = r.continuation
  } catch {
    relatedCont.value = undefined
  } finally {
    loadingRelated.value = false
  }
}
useInfinite(sentinel, more, '600px')

watch(
  d,
  async (det) => {
    related.value = det?.related ?? []
    relatedCont.value = det?.relatedContinuation
    ryd.value = null
    if (det) {
      document.title = `${det.title} - Opentube`
      lib.loadProgress(det.related.filter((r) => r.type === 'video').map((r) => r.id))
      if (settings.s.ryd) {
        const id = det.id
        const r = await api.dislikes(id).catch(() => null)
        if (player.videoId === id) ryd.value = r
      }
    }
  },
  { immediate: true }
)

watch(() => [route.query.v, route.query.list, route.query.local, route.query.t], syncRoute, { immediate: true })

onMounted(() => (player.watchSlot = true))
onBeforeUnmount(() => {
  player.watchSlot = false
  document.title = 'Opentube'
})

function share(): void {
  api.copyText(shareUrl.value)
  ui.toast('Link copied to clipboard')
  shareOpen.value = false
}

function moreMenu(e: MouseEvent): void {
  const v = summaryItem.value
  if (!v) return
  ui.openMenu(e, [
    { label: 'Add to queue', icon: 'queue', run: () => player.addToQueue(plain(v)) },
    { label: 'Open on youtube.com', icon: 'openNew', run: () => api.openExternal(`https://www.youtube.com/watch?v=${v.id}&t=${Math.floor(player.currentTime)}`) },
    { label: 'Copy video ID', icon: 'link', run: () => api.copyText(v.id) },
    {
      label: settings.s.theaterMode ? 'Default view' : 'Theater mode',
      icon: 'theater',
      run: () => settings.update({ theaterMode: !settings.s.theaterMode })
    }
  ])
}
</script>

<template>
  <div class="wgrid" :class="{ theater }">
    <div class="player-area">
      <div id="watch-player" class="player-slot" />
    </div>
      <div class="primary">

        <div v-if="player.detailsError && !d" class="error-box">
          <span>Couldn't load details, comments and recommendations.</span>
          <button class="btn small" @click="player.retryDetails()">Retry</button>
        </div>

        <template v-if="d || player.summary">
          <h1 class="title">
            <span v-if="d?.isLive" class="badge-live"><Icon name="live" :size="14" />LIVE</span>
            {{ title }}
          </h1>
          <div class="owner-row">
            <div class="owner">
              <RouterLink :to="`/channel/${d?.channel.id ?? player.summary?.channel?.id}`">
                <Avatar :src="d?.channel.avatar ?? player.summary?.channel?.avatar" :name="d?.channel.name" :size="40" />
              </RouterLink>
              <div class="owner-text">
                <RouterLink :to="`/channel/${d?.channel.id ?? player.summary?.channel?.id}`" class="owner-name">
                  {{ d?.channel.name ?? player.summary?.channel?.name }}
                  <Icon v-if="d?.channel.verified" name="checkCircle" :size="14" />
                </RouterLink>
                <div class="subs">{{ d?.channel.subscribers }}</div>
              </div>
              <SubscribeButton v-if="d" :channel="{ id: d.channel.id, name: d.channel.name, avatar: d.channel.avatar }" />
            </div>
            <div class="actions">
              <div class="seg">
                <button
                  class="seg-btn left"
                  :class="{ on: summaryItem && lib.liked.has(summaryItem.id) }"
                  title="Like (saves to Liked videos)"
                  @click="summaryItem && lib.toggleLike(plain(summaryItem))"
                >
                  <Icon :name="summaryItem && lib.liked.has(summaryItem.id) ? 'like' : 'likeOutline'" />
                  {{ compact(likes) }}
                </button>
                <span class="seg-sep" />
                <button class="seg-btn right" title="Dislikes from Return YouTube Dislike">
                  <Icon name="dislikeOutline" />
                  {{ ryd ? compact(ryd.dislikes) : '' }}
                </button>
                <div v-if="ratio != null" class="ratio" :title="`${Math.round(ratio * 100)}% liked`">
                  <div :style="{ width: ratio * 100 + '%' }" />
                </div>
              </div>
              <div class="share-wrap">
                <button class="btn" @click="shareOpen = !shareOpen"><Icon name="share" /> Share</button>
                <div v-if="shareOpen" class="share-pop" @mouseleave="shareOpen = false">
                  <input class="input" readonly :value="shareUrl" @focus="($event.target as HTMLInputElement).select()" />
                  <label class="at"><input v-model="shareAtTime" type="checkbox" /> Start at current time</label>
                  <button class="btn primary" @click="share">Copy</button>
                </div>
              </div>
              <button class="btn" @click="summaryItem && (ui.downloadDialog = plain(summaryItem))"><Icon name="download" /> Download</button>
              <button class="btn" @click="summaryItem && (ui.saveDialog = plain(summaryItem))"><Icon name="save" /> Save</button>
              <button class="icon-btn chipish" @click="moreMenu"><Icon name="moreHoriz" /></button>
            </div>
          </div>

          <Description v-if="d" :d="d" />
          <div v-else class="skeleton" style="height: 100px; margin-top: 12px; border-radius: 12px" />

          <Comments
            v-if="d && !settings.s.hideComments && !d.isLive && !player.localFile"
            :key="d.id"
            :video-id="d.id"
            :count="d.commentCount"
            class="comments-primary"
          />
        </template>
      </div>

      <div class="secondary">
        <LiveChat v-if="d?.hasLiveChat && d.isLive" :video-id="d.id" />
        <QueuePanel v-if="player.queue" />
        <template v-if="!settings.s.hideRelated">
          <div class="related">
            <template v-for="item in relatedVisible" :key="item.type + item.id">
              <CompactVideo v-if="item.type === 'video'" :video="item" />
              <PlaylistCard v-else-if="item.type === 'playlist'" :playlist="item" row class="rel-pl" />
            </template>
            <template v-if="player.loadingDetails && !related.length">
              <div v-for="n in 10" :key="n" class="rel-sk">
                <div class="skeleton" style="width: 168px; aspect-ratio: 16/9" />
                <div style="flex: 1">
                  <div class="skeleton" style="height: 14px; margin-bottom: 8px" />
                  <div class="skeleton" style="height: 12px; width: 60%" />
                </div>
              </div>
            </template>
            <div v-if="loadingRelated" class="spinner" />
            <div ref="sentinel" style="height: 1px" />
          </div>
        </template>
      </div>
  </div>
</template>

<style scoped>
.wgrid {
  display: grid;
  grid-template-columns: minmax(24px, 1fr) minmax(0, 1310px) 402px minmax(24px, 1fr);
  grid-template-areas:
    '. player side .'
    '. info side .';
  /* a tall sidebar must stretch the info row, not push the title away from the player */
  grid-template-rows: auto 1fr;
  column-gap: 24px;
  row-gap: 0;
  align-items: start;
  padding: 24px 0 48px;
}
.wgrid.theater {
  padding-top: 0;
  grid-template-areas:
    'player player player player'
    '. info side .';
}
.player-area {
  grid-area: player;
  margin-left: -24px;
}
.wgrid:not(.theater) .player-area {
  margin-left: 0;
}
.primary {
  grid-area: info;
  min-width: 0;
}
.secondary {
  grid-area: side;
  min-width: 0;
}
.wgrid:not(.theater) .secondary {
  grid-row: 1 / span 2;
}
.player-slot {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: calc(100vh - 170px);
  background: #000;
  border-radius: 12px;
  overflow: hidden;
}
.theater .player-area {
  margin: 0 0 24px;
}
.theater .player-slot {
  aspect-ratio: auto;
  height: min(calc(100vh - 169px), 56.25vw);
  max-height: none;
  border-radius: 0;
}
@media (max-width: 1100px) {
  .wgrid,
  .wgrid.theater {
    grid-template-columns: 16px minmax(0, 1fr) 16px;
    grid-template-rows: auto;
    grid-template-areas:
      '. player .'
      '. info .'
      '. side .';
  }
  .wgrid.theater {
    grid-template-areas:
      'player player player'
      '. info .'
      '. side .';
  }
  .wgrid:not(.theater) .secondary {
    grid-row: auto;
    margin-top: 24px;
  }
}
.title {
  font-size: 20px;
  line-height: 28px;
  font-weight: 700;
  margin: 12px 0 8px;
  word-break: break-word;
  display: flex;
  align-items: center;
  gap: 8px;
}
.owner-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.owner {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.owner-text {
  min-width: 0;
  margin-right: 12px;
}
.owner-name {
  font-size: 16px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 4px;
}
.subs {
  font-size: 12px;
  color: var(--fg-2);
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.seg {
  display: flex;
  align-items: center;
  background: var(--bg-chip);
  border-radius: 18px;
  height: 36px;
  position: relative;
}
.seg-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 16px;
  font-weight: 500;
}
.seg-btn.left {
  border-radius: 18px 0 0 18px;
}
.seg-btn.right {
  border-radius: 0 18px 18px 0;
}
.seg-btn:hover {
  background: var(--bg-chip-hover);
}
.seg-btn.on {
  color: var(--fg);
}
.seg-sep {
  width: 1px;
  height: 24px;
  background: var(--border-input);
}
.ratio {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: -6px;
  height: 2px;
  background: var(--fg-3);
}
.ratio div {
  height: 100%;
  background: var(--fg);
}
.chipish {
  background: var(--bg-chip);
  width: 36px;
  height: 36px;
}
.share-wrap {
  position: relative;
}
.share-pop {
  position: absolute;
  top: 44px;
  right: 0;
  width: 360px;
  background: var(--bg-menu);
  border-radius: 12px;
  padding: 16px;
  box-shadow: var(--shadow);
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.at {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.related {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.rel-pl :deep(.stack) {
  width: 168px;
}
.rel-sk {
  display: flex;
  gap: 8px;
}
</style>
