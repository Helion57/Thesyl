<script setup lang="ts">
import { computed, onActivated, ref } from 'vue'
import type { HistoryEntry } from '@shared/types'
import Icon from '@/components/Icon.vue'
import VideoRow from '@/components/VideoRow.vue'
import Modal from '@/components/Modal.vue'
import { api, plain } from '@/lib/api'
import { dayLabel } from '@/lib/format'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { useLibrary } from '@/stores/library'

defineOptions({ name: 'History' })
const settings = useSettings()
const ui = useUi()
const lib = useLibrary()
const entries = ref<HistoryEntry[]>([])
const loading = ref(false)
const q = ref('')
const limit = ref(80)
const confirmClear = ref(false)
const searches = ref<string[]>([])
const kind = ref<'videos' | 'shorts'>('videos')

const filtered = computed(() => {
  const f = q.value.trim().toLowerCase()
  return entries.value.filter((e) => {
    if (kind.value === 'shorts' ? !e.video.isShort : e.video.isShort) return false
    return !f || e.video.title.toLowerCase().includes(f) || e.video.channel?.name.toLowerCase().includes(f)
  })
})
const groups = computed(() => {
  const out: { label: string; items: HistoryEntry[] }[] = []
  for (const e of filtered.value.slice(0, limit.value)) {
    const label = dayLabel(e.watchedAt)
    const last = out[out.length - 1]
    if (last && last.label === label) last.items.push(e)
    else out.push({ label, items: [e] })
  }
  return out
})

async function load(): Promise<void> {
  loading.value = true
  try {
    entries.value = await api.history()
    searches.value = await api.searchHistory()
    const p: Record<string, number> = {}
    for (const e of entries.value.slice(0, 300)) {
      const d = e.video.durationSec
      if (d) p[e.video.id] = Math.min(1, e.progressSec / d)
    }
    lib.progress = { ...lib.progress, ...p }
  } finally {
    loading.value = false
  }
}

async function remove(e: HistoryEntry): Promise<void> {
  await api.removeHistory(e.video.id)
  entries.value = entries.value.filter((x) => x.video.id !== e.video.id)
  ui.toast('Removed from watch history', {
    label: 'Undo',
    run: async () => {
      await api.addHistory(plain(e.video), e.progressSec)
      load()
    }
  })
}

async function clearAll(): Promise<void> {
  await api.clearHistory()
  entries.value = []
  lib.progress = {}
  confirmClear.value = false
  ui.toast('Watch history cleared')
}

async function clearSearches(): Promise<void> {
  await api.clearSearchHistory()
  searches.value = []
  ui.toast('Search history cleared')
}

function onScroll(e: Event): void {
  const t = e.target as HTMLElement
  if (t.scrollTop + t.clientHeight > t.scrollHeight - 1500 && limit.value < filtered.value.length) limit.value += 80
}

let bound = false
onActivated(() => {
  document.title = 'Watch history - Thesyl'
  if (!bound) {
    document.getElementById('main-scroll')?.addEventListener('scroll', onScroll, { passive: true })
    bound = true
  }
  load()
})
</script>

<template>
  <div class="history">
    <div class="main">
      <h1 class="page-title">Watch history</h1>
      <div class="chips">
        <button class="chip" :class="{ active: kind === 'videos' }" @click="kind = 'videos'">Videos</button>
        <button class="chip" :class="{ active: kind === 'shorts' }" @click="kind = 'shorts'">Shorts</button>
      </div>
      <div v-if="settings.s.historyPaused" class="paused-note">
        <Icon name="pause" :size="20" /> Watch history is paused. New videos you watch won't be added.
      </div>
      <div v-if="!loading && !filtered.length" class="empty">
        <Icon name="history" :size="64" />
        <p>{{ q ? 'No matches in your history.' : 'Videos you watch will show up here.' }}</p>
      </div>
      <section v-for="g in groups" :key="g.label">
        <h2 class="section-title">{{ g.label }}</h2>
        <div v-if="kind === 'shorts'" class="shorts">
          <RouterLink v-for="e in g.items" :key="e.video.id + e.watchedAt" :to="`/shorts/${e.video.id}`" class="short">
            <img :src="`https://i.ytimg.com/vi/${e.video.id}/oar2.jpg`" alt="" loading="lazy" @error="($event.target as HTMLImageElement).src = e.video.thumbnail" />
            <div class="clamp-2">{{ e.video.title }}</div>
          </RouterLink>
        </div>
        <div v-else class="rows">
          <VideoRow
            v-for="e in g.items"
            :key="e.video.id + e.watchedAt"
            :video="e.video"
            :query="e.progressSec > 5 ? { t: String(Math.floor(e.progressSec)) } : {}"
            removable
            :extra-menu="[{ label: 'Remove from watch history', icon: 'delete', run: () => remove(e) }]"
            @remove="remove(e)"
          />
        </div>
      </section>
    </div>

    <aside class="side">
      <div class="search">
        <Icon name="search" :size="20" />
        <input v-model="q" placeholder="Search watch history" />
      </div>
      <button class="side-btn" @click="confirmClear = true"><Icon name="delete" /> Clear all watch history</button>
      <button class="side-btn" @click="settings.update({ historyPaused: !settings.s.historyPaused })">
        <Icon :name="settings.s.historyPaused ? 'play' : 'pause'" />
        {{ settings.s.historyPaused ? 'Turn on watch history' : 'Pause watch history' }}
      </button>
      <button class="side-btn" :disabled="!searches.length" @click="clearSearches"><Icon name="search" /> Clear search history ({{ searches.length }})</button>
      <button class="side-btn" @click="settings.update({ searchHistory: !settings.s.searchHistory })">
        <span class="switch" :class="{ on: settings.s.searchHistory }" />
        Remember searches
      </button>
      <p class="note">History stays on this computer and is only used for your resume points and Home recommendations.</p>
    </aside>

    <Modal v-if="confirmClear" title="Clear watch history?" :width="420" @close="confirmClear = false">
      <p class="muted">This removes all {{ entries.length }} videos from your history, including resume points. Your Home feed suggestions will start fresh.</p>
      <div class="modal-btns">
        <button class="btn" @click="confirmClear = false">Cancel</button>
        <button class="btn primary" @click="clearAll">Clear watch history</button>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.history {
  display: flex;
  gap: 48px;
  padding: 24px;
  max-width: 1300px;
  margin: 0 auto;
}
.main {
  flex: 1;
  min-width: 0;
}
.rows {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.shorts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 12px;
}
.short img {
  width: 100%;
  aspect-ratio: 9 / 16;
  object-fit: cover;
  border-radius: 12px;
  margin-bottom: 6px;
  background: var(--skeleton);
}
.short div {
  font-size: 14px;
  font-weight: 500;
}
.paused-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--bg-hover);
  margin-bottom: 16px;
  font-size: 14px;
}
.side {
  width: 320px;
  flex-shrink: 0;
  position: sticky;
  top: 24px;
  align-self: flex-start;
  padding-top: 72px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.search {
  display: flex;
  align-items: center;
  gap: 10px;
  border-bottom: 1px solid var(--fg-3);
  height: 40px;
  margin-bottom: 16px;
  color: var(--fg-2);
}
.search:focus-within {
  border-bottom: 2px solid var(--fg);
}
.search input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: none;
  color: var(--fg);
  font-size: 14px;
}
.side-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  padding: 0 12px;
  border-radius: 22px;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.side-btn:hover:not(:disabled) {
  background: var(--bg-hover);
}
.side-btn:disabled {
  opacity: 0.5;
}
.note {
  font-size: 12px;
  color: var(--fg-3);
  padding: 12px;
  line-height: 18px;
}
.modal-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
@media (max-width: 1000px) {
  .history {
    flex-direction: column-reverse;
  }
  .side {
    position: static;
    width: 100%;
    padding-top: 0;
  }
}
</style>
