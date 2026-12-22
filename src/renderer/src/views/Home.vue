<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import type { FeedItem } from '@shared/types'
import FeedGrid from '@/components/FeedGrid.vue'
import Icon from '@/components/Icon.vue'
import { api } from '@/lib/api'
import { homeVisits, scroller } from '@/router'
import { useLibrary } from '@/stores/library'

defineOptions({ name: 'Home' })
const lib = useLibrary()

const CHIPS = ['All', 'From your subscriptions', 'Music', 'Gaming', 'News', 'Live', 'Podcasts', 'Learning', 'Sports', 'Science', 'Technology', 'Comedy', 'Cooking', 'Travel']
const chip = ref('All')
const items = ref<FeedItem[]>([])
const continuation = ref<string | undefined>()
const moreHome = ref(false)
const loading = ref(false)
const error = ref<string | null>(null)
let loadedAt = 0
let request = 0
let seenVisits = 0

async function load(): Promise<void> {
  const mine = ++request
  const c = chip.value
  loading.value = true
  error.value = null
  items.value = []
  continuation.value = undefined
  moreHome.value = false
  scroller()?.scrollTo({ top: 0 })
  try {
    let next: FeedItem[]
    let token: string | undefined
    let endless = false
    if (c === 'All') {
      const r = await api.homeFeed(true)
      next = r.items
      endless = r.hasMore
    } else if (c === 'From your subscriptions') {
      next = (await api.subscriptionFeed(false)).items
    } else {
      const r = c === 'Live' ? await api.search('live', { type: 'video', features: ['live'] }) : await api.explore(c)
      next = r.items
      token = r.continuation
    }
    // A newer load (another chip, another refresh) owns the page now.
    if (mine !== request) return
    items.value = next
    continuation.value = token
    moreHome.value = endless
    loadedAt = Date.now()
  } catch (e) {
    if (mine === request) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (mine === request) loading.value = false
  }
}

async function more(): Promise<void> {
  const token = continuation.value
  if (loading.value || (!token && !moreHome.value)) return
  const mine = request
  loading.value = true
  try {
    const r = token ? await api.continuation(token) : await api.homeFeed(false)
    if (mine !== request) return
    const seen = new Set(items.value.map((i) => i.id))
    const added = r.items.filter((i) => !seen.has(i.id))
    items.value = [...items.value, ...added]
    if (token) continuation.value = 'continuation' in r ? r.continuation : undefined
    else moreHome.value = added.length > 0
  } catch {
    if (mine !== request) return
    continuation.value = undefined
    moreHome.value = false
  } finally {
    if (mine === request) loading.value = false
  }
}

function pick(c: string): void {
  chip.value = c
  load()
}

const empty = computed(() => !loading.value && !error.value && !items.value.length)

// Going Home (sidebar, logo, menu) always brings a new feed. Back keeps your place.
watch(homeVisits, () => pick('All'))

function onKey(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'r') {
    e.preventDefault()
    load()
  }
}
onMounted(load)
onActivated(() => {
  window.addEventListener('keydown', onKey)
  if (loadedAt && Date.now() - loadedAt > 1000 * 60 * 30 && homeVisits.value === seenVisits) load()
  seenVisits = homeVisits.value
})
onDeactivated(() => {
  window.removeEventListener('keydown', onKey)
  seenVisits = homeVisits.value
})
</script>

<template>
  <div class="page">
    <div class="chips sticky">
      <button class="chip refresh" title="Refresh (⌘R)" @click="load"><Icon name="refresh" :size="18" /></button>
      <button v-for="c in CHIPS" :key="c" class="chip" :class="{ active: chip === c }" @click="pick(c)">{{ c }}</button>
    </div>
    <div v-if="!lib.subscriptions.length && chip === 'All' && !loading" class="welcome">
      <Icon name="subscriptions" :size="28" />
      <div>
        <b>Make Thesyl yours.</b>
        Subscribe to channels or import your subscriptions from YouTube, FreeTube or NewPipe. Your home feed learns from what you watch, right here on your computer.
      </div>
      <RouterLink to="/settings#data" class="btn">Import subscriptions</RouterLink>
    </div>
    <div v-if="error" class="error-box">{{ error }}</div>
    <div v-if="empty" class="empty">
      <Icon name="explore" :size="64" />
      <h2>Nothing here yet</h2>
      <p>Try searching for something, or pick a topic above.</p>
    </div>
    <FeedGrid :items="items" :loading="loading" :has-more="!!continuation || moreHome" @more="more" />
  </div>
</template>

<style scoped>
.sticky {
  position: sticky;
  top: 0;
  z-index: 5;
  background: var(--bg);
  margin-bottom: 12px;
}
.refresh {
  display: inline-flex;
  align-items: center;
  flex: none;
}
.welcome {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 20px;
  border-radius: 12px;
  background: var(--bg-desc);
  margin-bottom: 24px;
  line-height: 20px;
}
.welcome div {
  flex: 1;
}
</style>
