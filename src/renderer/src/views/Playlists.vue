<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { PlaylistItem } from '@shared/types'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import PlaylistCard from '@/components/PlaylistCard.vue'
import { api } from '@/lib/api'
import { LIKED, WATCH_LATER, useLibrary } from '@/stores/library'
import { useRouter } from 'vue-router'

const lib = useLibrary()
const router = useRouter()
const filter = ref<'all' | 'local' | 'saved'>('all')
const sort = ref<'recent' | 'az'>('recent')
const createOpen = ref(false)
const name = ref('')
const desc = ref('')

const thumbOf = (id?: string): string => (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '')

const localCards = computed(() => {
  const special = [WATCH_LATER, LIKED]
  const list = [...lib.playlists].sort((a, b) => {
    const sa = special.indexOf(a.id)
    const sb = special.indexOf(b.id)
    if (sa !== -1 || sb !== -1) return (sa === -1 ? 9 : sa) - (sb === -1 ? 9 : sb)
    return sort.value === 'az' ? a.name.localeCompare(b.name) : b.updatedAt - a.updatedAt
  })
  return list.map<PlaylistItem>((p) => ({
    type: 'playlist',
    id: p.id,
    title: p.name,
    local: true,
    videoCount: `${p.videos.length}`,
    thumbnail: thumbOf(p.videos[0]?.id)
  }))
})
const savedCards = computed(() => {
  const list = lib.saved.map<PlaylistItem>((s) => ({
    type: 'playlist',
    id: s.id,
    title: s.title,
    thumbnail: s.thumbnail,
    videoCount: s.videoCount,
    channel: s.channel ? { id: '', name: s.channel } : undefined
  }))
  return sort.value === 'az' ? list.sort((a, b) => a.title.localeCompare(b.title)) : list
})
const cards = computed(() =>
  filter.value === 'local' ? localCards.value : filter.value === 'saved' ? savedCards.value : [...localCards.value, ...savedCards.value]
)

async function create(): Promise<void> {
  if (!name.value.trim()) return
  const p = await api.createPlaylist(name.value.trim(), desc.value.trim() || undefined)
  await lib.reloadPlaylists()
  createOpen.value = false
  name.value = ''
  desc.value = ''
  router.push({ name: 'playlist', query: { list: p.id } })
}

onMounted(() => {
  document.title = 'Playlists - Opentube'
  lib.load()
})
</script>

<template>
  <div class="page">
    <h1 class="page-title">Playlists</h1>
    <div class="toolbar">
      <div class="chips">
        <button class="chip" :class="{ active: filter === 'all' }" @click="filter = 'all'">All</button>
        <button class="chip" :class="{ active: filter === 'local' }" @click="filter = 'local'">Your playlists</button>
        <button class="chip" :class="{ active: filter === 'saved' }" @click="filter = 'saved'">Saved</button>
      </div>
      <div class="right">
        <select v-model="sort" class="input sel">
          <option value="recent">Recently updated</option>
          <option value="az">A to Z</option>
        </select>
        <button class="btn" @click="createOpen = true"><Icon name="add" /> New playlist</button>
      </div>
    </div>
    <div v-if="!cards.length" class="empty"><p>Nothing here yet. Save a playlist from YouTube or create your own.</p></div>
    <div class="grid pl-grid">
      <PlaylistCard v-for="p in cards" :key="p.id" :playlist="p" />
    </div>

    <Modal v-if="createOpen" title="New playlist" :width="440" @close="createOpen = false">
      <label class="field">
        <span>Name</span>
        <input v-model="name" class="input" maxlength="150" autofocus @keydown.enter="create" />
      </label>
      <label class="field">
        <span>Description (optional)</span>
        <textarea v-model="desc" class="input" rows="3" />
      </label>
      <div class="modal-btns">
        <button class="btn" @click="createOpen = false">Cancel</button>
        <button class="btn primary" :disabled="!name.trim()" @click="create">Create</button>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.right {
  display: flex;
  gap: 8px;
  align-items: center;
}
.sel {
  width: auto;
}
.pl-grid {
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
  font-size: 13px;
  color: var(--fg-2);
}
.modal-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
