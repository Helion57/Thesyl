<script setup lang="ts">
import { computed, onActivated, onMounted, ref } from 'vue'
import type { FeedItem, VideoItem } from '@shared/types'
import FeedGrid from '@/components/FeedGrid.vue'
import Icon from '@/components/Icon.vue'
import { api, plain } from '@/lib/api'
import { useLibrary } from '@/stores/library'

defineOptions({ name: 'Home' })
const lib = useLibrary()

const CHIPS = ['All', 'From your subscriptions', 'Music', 'Gaming', 'News', 'Live', 'Podcasts', 'Learning', 'Sports', 'Science', 'Technology', 'Comedy', 'Cooking', 'Travel']
const chip = ref('All')
const items = ref<FeedItem[]>([])
const continuation = ref<string | undefined>()
const loading = ref(false)
const error = ref<string | null>(null)
let loadedAt = 0

function interleave(a: FeedItem[], b: FeedItem[], ratio = 2): FeedItem[] {
  const out: FeedItem[] = []
  const seen = new Set<string>()
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    for (let k = 0; k < ratio && i < a.length; k++) {
      const x = a[i++]
      if (!seen.has(x.id)) (seen.add(x.id), out.push(x))
    }
    if (j < b.length) {
      const y = b[j++]
      if (!seen.has(y.id)) (seen.add(y.id), out.push(y))
    }
  }
  return out
}

async function load(keep = false): Promise<void> {
  loading.value = true
  error.value = null
  if (!keep) items.value = []
  continuation.value = undefined
  try {
    if (chip.value === 'All') {
      const [rec, subs] = await Promise.all([
        api.recommended(),
        lib.subscriptions.length ? api.subscriptionFeed(false).then((r) => r.items) : Promise.resolve([] as VideoItem[])
      ])
      const fresh = subs.filter((v) => (v.publishedAt ?? 0) > Date.now() - 1000 * 60 * 60 * 24 * 14)
      let mix = interleave(fresh, rec, 2)
      if (mix.length < 24) {
        const page = await api.home()
        mix = interleave(mix, page.items, 1)
        continuation.value = page.continuation
      }
      // Don't reshuffle the page under someone who already scrolled down.
      const atTop = (document.getElementById('main-scroll')?.scrollTop ?? 0) < 60
      if (!keep || atTop || !items.value.length) items.value = mix
      api.saveHomeSnapshot(plain(mix.filter((i): i is VideoItem => i.type === 'video').slice(0, 60))).catch(() => undefined)
    } else if (chip.value === 'From your subscriptions') {
      items.value = (await api.subscriptionFeed(false)).items
    } else if (chip.value === 'Live') {
      const r = await api.search('live', { type: 'video', features: ['live'] })
      items.value = r.items
      continuation.value = r.continuation
    } else {
      const r = await api.explore(chip.value)
      items.value = r.items
      continuation.value = r.continuation
    }
    loadedAt = Date.now()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function more(): Promise<void> {
  if (!continuation.value || loading.value) return
  loading.value = true
  try {
    const r = await api.continuation(continuation.value)
    const seen = new Set(items.value.map((i) => i.id))
    items.value = [...items.value, ...r.items.filter((i) => !seen.has(i.id))]
    continuation.value = r.continuation
  } catch (e) {
    continuation.value = undefined
  } finally {
    loading.value = false
  }
}

function pick(c: string): void {
  chip.value = c
  load(false)
}

const empty = computed(() => !loading.value && !error.value && !items.value.length)

onMounted(async () => {
  // Paint the last feed at once, then refresh in the background.
  const snap = await api.homeSnapshot().catch(() => [] as VideoItem[])
  if (snap.length && !items.value.length) items.value = snap
  load(!!snap.length)
})
onActivated(() => {
  // refresh the home feed if it's been a while
  if (Date.now() - loadedAt > 1000 * 60 * 30) load(true)
})
</script>

<template>
  <div class="page">
    <div class="chips sticky">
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
    <FeedGrid :items="items" :loading="loading" :has-more="!!continuation" @more="more" />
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
