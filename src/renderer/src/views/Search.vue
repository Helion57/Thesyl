<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { FeedItem, SearchFilters, VideoItem } from '@shared/types'
import VideoRow from '@/components/VideoRow.vue'
import ChannelRow from '@/components/ChannelRow.vue'
import PlaylistCard from '@/components/PlaylistCard.vue'
import ShortCard from '@/components/ShortCard.vue'
import Icon from '@/components/Icon.vue'
import { api } from '@/lib/api'
import { useInfinite } from '@/composables'
import { useLibrary } from '@/stores/library'
import { useSettings } from '@/stores/settings'
import { setShortsQueue } from '@/lib/shortsQueue'

defineOptions({ name: 'Search' })
const route = useRoute()
const router = useRouter()
const lib = useLibrary()
const settings = useSettings()

const items = ref<FeedItem[]>([])
const cont = ref<string | undefined>()
const loading = ref(false)
const error = ref<string | null>(null)
const corrected = ref<string | undefined>()
const showFilters = ref(false)
const filters = reactive<SearchFilters>({ type: 'all', uploadDate: 'all', duration: 'all', sort: 'relevance', features: [] })
const sentinel = ref<HTMLElement | null>(null)
const q = computed(() => String(route.query.search_query ?? ''))

const QUICK: { label: string; set: Partial<SearchFilters> }[] = [
  { label: 'All', set: { type: 'all' } },
  { label: 'Videos', set: { type: 'video' } },
  { label: 'Shorts', set: { type: 'shorts' } },
  { label: 'Channels', set: { type: 'channel' } },
  { label: 'Playlists', set: { type: 'playlist' } },
  { label: 'Movies', set: { type: 'movie' } }
]

const GROUPS = [
  {
    title: 'Upload date',
    key: 'uploadDate',
    opts: [
      ['today', 'Today'],
      ['week', 'This week'],
      ['month', 'This month'],
      ['year', 'This year']
    ]
  },
  {
    title: 'Type',
    key: 'type',
    opts: [
      ['video', 'Video'],
      ['shorts', 'Shorts'],
      ['channel', 'Channel'],
      ['playlist', 'Playlist'],
      ['movie', 'Movie']
    ]
  },
  {
    title: 'Duration',
    key: 'duration',
    opts: [
      ['under_three_mins', 'Under 3 minutes'],
      ['three_to_twenty_mins', '3 - 20 minutes'],
      ['over_twenty_mins', 'Over 20 minutes']
    ]
  },
  {
    title: 'Features',
    key: 'features',
    opts: [
      ['live', 'Live'],
      ['4k', '4K'],
      ['hd', 'HD'],
      ['subtitles', 'Subtitles/CC'],
      ['creative_commons', 'Creative Commons'],
      ['360', '360°'],
      ['hdr', 'HDR']
    ]
  },
  {
    title: 'Prioritize',
    key: 'sort',
    opts: [
      ['relevance', 'Relevance'],
      ['popularity', 'Popularity']
    ]
  }
] as const

function isOn(key: string, val: string): boolean {
  const v = (filters as Record<string, unknown>)[key]
  return Array.isArray(v) ? v.includes(val) : v === val
}
function toggleFilter(key: string, val: string): void {
  const f = filters as Record<string, unknown>
  if (key === 'features') {
    const arr = filters.features ?? []
    filters.features = arr.includes(val as never) ? arr.filter((x) => x !== val) : [...arr, val as never]
  } else f[key] = f[key] === val ? (key === 'sort' ? 'relevance' : 'all') : val
  run()
}

async function run(): Promise<void> {
  if (!q.value) return
  loading.value = true
  error.value = null
  items.value = []
  cont.value = undefined
  corrected.value = undefined
  try {
    const r = await api.search(q.value, JSON.parse(JSON.stringify(filters)))
    items.value = r.items
    cont.value = r.continuation
    corrected.value = r.correctedQuery
    lib.loadProgress(r.items.filter((i) => i.type === 'video').map((i) => i.id))
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function more(): Promise<void> {
  if (!cont.value || loading.value) return
  loading.value = true
  try {
    const r = await api.continuation(cont.value)
    const seen = new Set(items.value.map((i) => i.type + i.id))
    items.value.push(...r.items.filter((i) => !seen.has(i.type + i.id)))
    cont.value = r.continuation
  } catch {
    cont.value = undefined
  } finally {
    loading.value = false
  }
}
useInfinite(sentinel, more)

const blocked = computed(() => new Set(settings.s.blockedChannels.map((b) => b.id)))
const visible = computed(() =>
  items.value.filter((i) => !(i.type === 'video' && i.channel && blocked.value.has(i.channel.id)) && !(settings.s.hideShorts && i.type === 'video' && i.isShort && filters.type !== 'shorts'))
)
const shorts = computed(() => visible.value.filter((i): i is VideoItem => i.type === 'video' && !!i.isShort))
const shortsShelf = computed(() => filters.type !== 'shorts' && shorts.value.length > 0)
const list = computed(() => (shortsShelf.value ? visible.value.filter((i) => !(i.type === 'video' && i.isShort)) : visible.value))
const shelfAt = computed(() => Math.min(3, list.value.length))

watch(q, () => {
  Object.assign(filters, { type: 'all', uploadDate: 'all', duration: 'all', sort: 'relevance', features: [] })
  run()
}, { immediate: true })
</script>

<template>
  <div class="search-page">
    <div class="bar">
      <div class="chips">
        <button
          v-for="c in QUICK"
          :key="c.label"
          class="chip"
          :class="{ active: filters.type === c.set.type }"
          @click="Object.assign(filters, c.set); run()"
        >
          {{ c.label }}
        </button>
      </div>
      <button class="btn ghost" @click="showFilters = !showFilters"><Icon name="tune" /> Filters</button>
    </div>

    <div v-if="showFilters" class="filters">
      <div v-for="g in GROUPS" :key="g.title" class="fg">
        <div class="ft">{{ g.title }}</div>
        <button v-for="[val, label] in g.opts" :key="val" class="fo" :class="{ on: isOn(g.key, val) }" @click="toggleFilter(g.key, val)">
          {{ label }}
          <Icon v-if="isOn(g.key, val)" name="close" :size="16" />
        </button>
      </div>
    </div>

    <div v-if="corrected" class="corrected">
      Showing results for <a href="#" @click.prevent="router.push({ name: 'search', query: { search_query: corrected } })"><b>{{ corrected }}</b></a>
    </div>
    <div v-if="error" class="error-box">{{ error }}</div>

    <div class="results">
      <template v-for="(item, i) in list" :key="item.type + item.id">
        <div v-if="shortsShelf && i === shelfAt" class="shelf">
          <div class="section-title"><Icon name="shorts" /> Shorts</div>
          <div class="shorts-row">
            <ShortCard v-for="s in shorts.slice(0, 6)" :key="s.id" :video="s" @open="setShortsQueue(shorts)" />
          </div>
        </div>
        <VideoRow v-if="item.type === 'video' && !item.isShort" :video="item" />
        <div v-else-if="item.type === 'video'" class="short-inline">
          <ShortCard :video="item" @open="setShortsQueue(shorts)" />
        </div>
        <ChannelRow v-else-if="item.type === 'channel'" :channel="item" />
        <PlaylistCard v-else-if="item.type === 'playlist'" :playlist="item" row />
      </template>
      <div v-if="loading" class="spinner" />
      <div v-if="!loading && !error && !list.length && !shorts.length" class="empty">
        <Icon name="search" :size="64" />
        <h2>No results found</h2>
        <p>Try different keywords or remove search filters.</p>
      </div>
      <div ref="sentinel" style="height: 1px" />
    </div>
  </div>
</template>

<style scoped>
.search-page {
  max-width: 1280px;
  margin: 0 auto;
  padding: 0 24px 48px;
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  position: sticky;
  top: 0;
  background: var(--bg);
  z-index: 5;
}
.bar .chips {
  flex: 1;
}
.filters {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 24px;
  padding: 16px 0 24px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 16px;
}
.ft {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  padding-bottom: 12px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--border);
  letter-spacing: 0.3px;
}
.fo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 8px 0;
  color: var(--fg-2);
  font-size: 14px;
  text-align: left;
}
.fo:hover,
.fo.on {
  color: var(--fg);
}
.fo.on {
  font-weight: 600;
}
.corrected {
  margin: 8px 0 16px;
  color: var(--fg-2);
}
.corrected a {
  color: #3ea6ff;
}
.results {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 8px;
}
.shelf {
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  padding-bottom: 20px;
}
.shorts-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}
.short-inline {
  width: 200px;
}
</style>
