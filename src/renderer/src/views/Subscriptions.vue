<script setup lang="ts">
import { computed, onActivated, onMounted, ref } from 'vue'
import type { VideoItem } from '@shared/types'
import Avatar from '@/components/Avatar.vue'
import Icon from '@/components/Icon.vue'
import ShortCard from '@/components/ShortCard.vue'
import VideoCard from '@/components/VideoCard.vue'
import VideoRow from '@/components/VideoRow.vue'
import { useColumns } from '@/composables'
import { api } from '@/lib/api'
import { feedBucket, timeAgo } from '@/lib/format'
import { setShortsQueue } from '@/lib/shortsQueue'
import { useLibrary } from '@/stores/library'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'

defineOptions({ name: 'Subscriptions' })
const lib = useLibrary()
const settings = useSettings()
const ui = useUi()
const { cols, el } = useColumns(300)

const items = ref<VideoItem[]>([])
const errors = ref<string[]>([])
const updatedAt = ref(0)
const loading = ref(false)
const view = ref<'grid' | 'list'>((localStorage.getItem('ot-subs-view') as 'grid' | 'list') || 'grid')
const kind = ref<'all' | 'videos' | 'shorts' | 'live'>('all')
const limit = ref(60)
const showErrors = ref(false)

const BUCKETS = ['Today', 'Yesterday', 'This week', 'This month', 'Older']

const filtered = computed(() => {
  const blocked = new Set(settings.s.blockedChannels.map((b) => b.id))
  const kw = settings.s.blockedKeywords.map((k) => k.toLowerCase()).filter(Boolean)
  return items.value.filter((v) => {
    if (v.channel && blocked.has(v.channel.id)) return false
    if (kw.some((k) => v.title.toLowerCase().includes(k))) return false
    if (settings.s.hideWatchedInFeeds && (lib.progress[v.id] ?? 0) > 0.9) return false
    if (kind.value === 'videos') return !v.isShort && !v.isLive
    if (kind.value === 'shorts') return !!v.isShort
    if (kind.value === 'live') return !!v.isLive || !!v.isUpcoming
    return !(v.isShort && settings.s.hideShorts)
  })
})
const shortsList = computed(() => filtered.value.filter((v) => v.isShort))
const groups = computed(() => {
  const g = new Map<string, VideoItem[]>()
  for (const v of filtered.value.slice(0, limit.value)) {
    const b = feedBucket(v.publishedAt)
    if (!g.has(b)) g.set(b, [])
    g.get(b)!.push(v)
  }
  return BUCKETS.filter((b) => g.has(b)).map((b) => ({ label: b, items: g.get(b)! }))
})

async function load(force = false): Promise<void> {
  if (!lib.subscriptions.length) {
    items.value = []
    return
  }
  loading.value = true
  try {
    const r = await api.subscriptionFeed(force)
    items.value = r.items
    errors.value = r.errors
    updatedAt.value = r.updatedAt
    lib.loadProgress(r.items.slice(0, 200).map((v) => v.id))
    ui.newVideos = []
  } catch (e) {
    ui.toast(e instanceof Error ? e.message : String(e))
  } finally {
    loading.value = false
  }
}

function setView(v: 'grid' | 'list'): void {
  view.value = v
  localStorage.setItem('ot-subs-view', v)
}

function onScroll(e: Event): void {
  const t = e.target as HTMLElement
  if (t.scrollTop + t.clientHeight > t.scrollHeight - 1500 && limit.value < filtered.value.length) limit.value += 60
}

onMounted(() => {
  document.getElementById('main-scroll')?.addEventListener('scroll', onScroll, { passive: true })
  load()
})
onActivated(() => {
  document.title = 'Subscriptions - Thesyl'
  if (updatedAt.value && Date.now() - updatedAt.value > 10 * 60 * 1000) load()
  else if (!items.value.length && lib.subscriptions.length && !loading.value) load()
})
</script>

<template>
  <div ref="el" class="page subs">
    <div v-if="!lib.subscriptions.length" class="empty big">
      <Icon name="subscriptions" :size="96" />
      <h2>Don't miss new videos</h2>
      <p>Subscribe to channels and their newest videos show up here. Nothing is sent to Google: Thesyl keeps your subscriptions on this computer.</p>
      <div class="empty-btns">
        <RouterLink to="/" class="btn primary">Find channels</RouterLink>
        <RouterLink to="/settings#data" class="btn">Import from YouTube, FreeTube or NewPipe</RouterLink>
      </div>
    </div>

    <template v-else>
      <div class="head">
        <div class="avatars">
          <RouterLink v-for="s in lib.subscriptions.slice(0, 14)" :key="s.id" :to="`/channel/${s.id}`" :title="s.name">
            <Avatar :src="s.avatar" :name="s.name" :size="48" />
          </RouterLink>
          <RouterLink to="/feed/channels" class="manage">Manage</RouterLink>
        </div>
      </div>
      <div class="toolbar">
        <div class="chips">
          <button class="chip" :class="{ active: kind === 'all' }" @click="kind = 'all'">All</button>
          <button class="chip" :class="{ active: kind === 'videos' }" @click="kind = 'videos'">Videos</button>
          <button v-if="!settings.s.hideShorts" class="chip" :class="{ active: kind === 'shorts' }" @click="kind = 'shorts'">Shorts</button>
          <button class="chip" :class="{ active: kind === 'live' }" @click="kind = 'live'">Live</button>
        </div>
        <div class="right">
          <span v-if="updatedAt" class="muted small">Updated {{ timeAgo(updatedAt) || 'just now' }}</span>
          <button v-if="errors.length" class="btn small ghost warn" @click="showErrors = !showErrors">
            <Icon name="info" :size="18" /> {{ errors.length }} failed
          </button>
          <button class="icon-btn" title="Refresh" :disabled="loading" @click="load(true)"><Icon name="refresh" :class="{ spin: loading }" /></button>
          <button class="icon-btn" :class="{ on: view === 'grid' }" title="Grid" @click="setView('grid')"><Icon name="grid" /></button>
          <button class="icon-btn" :class="{ on: view === 'list' }" title="List" @click="setView('list')"><Icon name="menu" /></button>
        </div>
      </div>
      <div v-if="showErrors" class="error-box small">
        <div v-for="e in errors" :key="e">{{ e }}</div>
      </div>

      <div v-if="loading && !items.length" class="grid" :style="{ '--cols': cols }">
        <div v-for="n in cols * 3" :key="n">
          <div class="skeleton" style="aspect-ratio: 16/9; border-radius: 12px" />
          <div class="skeleton" style="height: 16px; width: 85%; margin-top: 12px" />
          <div class="skeleton" style="height: 14px; width: 55%; margin-top: 8px" />
        </div>
      </div>
      <div v-else-if="!filtered.length && !loading" class="empty"><p>No videos here yet.</p></div>

      <section v-for="g in groups" :key="g.label" class="group">
        <h2 class="section-title">{{ g.label }}</h2>
        <div v-if="kind === 'shorts'" class="shorts-grid">
          <ShortCard v-for="v in g.items" :key="v.id" :video="v" @open="setShortsQueue(shortsList)" />
        </div>
        <template v-else-if="view === 'grid'">
          <div class="grid" :style="{ '--cols': cols }">
            <VideoCard v-for="v in g.items.filter((x) => !x.isShort)" :key="v.id" :video="v" />
          </div>
          <div v-if="g.items.some((x) => x.isShort)" class="shorts-grid">
            <ShortCard v-for="v in g.items.filter((x) => x.isShort)" :key="v.id" :video="v" @open="setShortsQueue(shortsList)" />
          </div>
        </template>
        <div v-else class="list">
          <VideoRow v-for="v in g.items" :key="v.id" :video="v" />
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.subs {
  padding-top: 16px;
}
.head {
  margin-bottom: 8px;
}
.avatars {
  display: flex;
  align-items: center;
  gap: 12px;
  overflow: hidden;
}
.manage {
  color: #3ea6ff;
  font-weight: 500;
  font-size: 14px;
  margin-left: 8px;
  white-space: nowrap;
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}
.toolbar .chips {
  margin: 12px 0;
}
.right {
  display: flex;
  align-items: center;
  gap: 4px;
}
.small {
  font-size: 13px;
}
.icon-btn.on {
  background: var(--bg-hover);
}
.warn {
  color: #f6b026;
}
.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.group {
  margin-bottom: 24px;
}
.grid + .shorts-grid {
  margin-top: 24px;
}
.shorts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 16px;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1100px;
}
.empty.big {
  max-width: 520px;
  margin: 80px auto;
  text-align: center;
}
.empty.big h2 {
  font-size: 24px;
  margin: 16px 0 8px;
}
.empty-btns {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-top: 20px;
  flex-wrap: wrap;
}
</style>
